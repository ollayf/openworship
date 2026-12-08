import { startSkill, pageText, untilText } from "./browser-skill.mjs";
import { api, base, person, check, supabaseMode, ensureAccount, loginLink } from "./lib.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const s = startSkill();
await s.init();
process.on("exit", () => s.stop());
const text = async (handle) => pageText(await s.call("browser_snapshot", { handle }));
const signIn = async (email, name) => {
  if (supabaseMode) {
    await ensureAccount(email, name);
    const { handle } = await s.call("browser_open", { url: await loginLink(email), purpose: "sign in" });
    await untilText(() => text(handle), (t) => t.includes("sign out"));
    return handle;
  }
  const { handle } = await s.call("browser_open", { url: `${base}/login`, purpose: "sign in" });
  await wait(1200);
  await s.call("browser_type", { handle, selector: "input[type=email]", text: email });
  await s.call("browser_click", { handle, selector: "role=button[name=/sign in/i]" });
  await untilText(() => text(handle), (t) => t.includes("sign out"));
  return handle;
};
const signOut = async (handle) => {
  await s.call("browser_click", { handle, selector: "role=button[name=/^sign out$/i]", timeout_ms: 15000 });
  await wait(600);
  const t = await text(handle);
  if (t.includes("sign out")) await s.call("browser_click", { handle, selector: "role=button[name=/^sign out$/i] >> nth=-1", timeout_ms: 5000 }).catch(() => {});
  await wait(1000);
};

try {
  const stamp = Date.now();
  const adaEmail = `skill-ada-${stamp}@example.test`;
  const benEmail = `skill-ben-${stamp}@example.test`;
  const ada = await person(adaEmail, "Ada");
  const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, { kind: "song", title: "Amazing Grace", content: { slides: [
    { id: "s1", kind: "lyric", section: "Verse 1", lines: ["Amazing grace how sweet the sound"] },
    { id: "s2", kind: "lyric", section: "Chorus", lines: ["My chains are gone"] }] } });
  const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, { title: "Sunday", entries: [{ item_id: song.id }] });

  let A = await signIn(adaEmail, "Ada");
  const home = await untilText(() => text(A), (t) => t.includes("sunday"));
  check(home.includes("sunday"), "skill: home lists the set");
  await s.call("browser_click", { handle: A, selector: 'role=link[name="Present"] >> nth=0' });
  const started = (await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (sets) => !!sets[0].live))[0];
  await s.call("browser_click", { handle: A, selector: 'role=button[name="Share"] >> nth=0', timeout_ms: 15000 });
  const offered = await untilText(() => text(A), (x) => x.includes("/screen/") && x.includes("turn on link"));
  check(!!started.live && !started.link && offered.includes("turn on link"), "skill: Present starts a session, leaves the set link off, and Share offers to turn it on");
  await s.call("browser_click", { handle: A, selector: "role=button[name=/^turn on link$/i] >> nth=0" });
  const live = (await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (sets) => !!sets[0].live && !!sets[0].link))[0];
  check(!!live.live && !!live.link, "skill: Turn on link switches the set link on");
  const t = await untilText(() => text(A), (x) => x.includes("/screen/") && x.includes("/follow/"));
  check(t.includes("/screen/") && t.includes("/follow/"), "skill: share dialog shows screen and follower links");
  const shot = await s.call("browser_screenshot", { handle: A });
  console.log("SHOT", shot.screenshot_path);

  const { handle: S } = await s.call("browser_open", { url: live.live.screen_url, purpose: "screen" });
  await wait(1500);
  await s.call("browser_click", { handle: S, selector: "role=button[name=/close/i]", timeout_ms: 5000 }).catch(() => {});
  const { handle: P } = await s.call("browser_open", { url: `${base}/present?gathering=${set.id}`, purpose: "operator" });
  await s.call("browser_click", { handle: P, selector: "text=Amazing grace how sweet the sound >> nth=0", timeout_ms: 15000 });
  const first = await untilText(() => text(S), (x) => x.includes("amazing grace how sweet"));
  check(first.includes("amazing grace how sweet"), "skill: screen shows the slide the operator clicks");
  await s.call("browser_click", { handle: P, selector: "text=My chains are gone >> nth=0" });
  const next = await untilText(() => text(S), (x) => x.includes("my chains are gone"));
  check(next.includes("my chains are gone"), "skill: screen follows the next slide");
  console.log("SHOT", (await s.call("browser_screenshot", { handle: S })).screenshot_path);

  const { handle: F } = await s.call("browser_open", { url: `${base}/follow/${live.link.code}`, purpose: "follower" });
  const ft = await untilText(() => text(F), (x) => x.includes("amazing grace") && x.includes("my chains are gone"));
  check(ft.includes("amazing grace") && ft.includes("my chains are gone"), "skill: follower page shows the whole set");

  await s.call("browser_click", { handle: P, selector: 'role=button[name="End session"] >> nth=0', timeout_ms: 5000 }).catch(() => {});
  await s.call("browser_click", { handle: P, selector: 'role=alertdialog >> role=button[name="End session"]', timeout_ms: 5000 }).catch(() => {});
  await api("POST", `/live/${live.live.id}/end`, ada.token).catch(() => {});
  const ended = await untilText(() => text(S), (x) => x.includes("ended"));
  check(ended.includes("ended"), "skill: ending the session tells the screen");

  const g = await api("POST", "/workspaces", ada.token, { name: "Skill Church" });
  const inv = await api("POST", `/workspaces/${g.id}/invitations`, ada.token, { role: "member" });
  await api("POST", `/workspaces/${g.id}/items`, ada.token, { kind: "song", title: "Group Hymn", content: { slides: [] } });
  await s.call("browser_open", { url: `${base}/`, purpose: "home" }).then(async ({ handle }) => { await signOut(handle); });
  const B = await signIn(benEmail, "Ben");
  await s.call("browser_open", { url: `${base}/join/${inv.code}`, purpose: "join" }).then(async ({ handle }) => {
    const invite = await untilText(() => text(handle), (t) => t.includes("join skill church"));
    check(invite.includes("join skill church"), "skill: invite link shows the group" + (invite.includes("join skill church") ? "" : `: ${invite.slice(0, 160)}`));
    await s.call("browser_click", { handle, selector: "role=button[name=/^join$/i]" });
    const joined = await untilText(() => text(handle), (t) => t.includes("group hymn"));
    check(joined.includes("group hymn"), "skill: after joining, the group's catalogue shows");
  });

  const ben = await person(benEmail, "Ben");
  const mine = await api("POST", `/workspaces/${ben.ws}/items`, ben.token, { kind: "song", title: "Deleted Song", content: { slides: [] } });
  await api("DELETE", `/items/${mine.id}`, ben.token);
  await s.call("browser_open", { url: `${base}/`, purpose: "trash" }).then(async ({ handle }) => {
    await s.call("browser_click", { handle, selector: "role=button[name=/skill church/i] >> nth=0", timeout_ms: 15000 }).catch(() => {});
    await s.call("browser_click", { handle, selector: "role=menuitem[name=/personal/i] >> nth=0", timeout_ms: 5000 }).catch(() => {});
    await wait(1500);
    await s.call("browser_click", { handle, selector: "role=button[name=/^settings$/i]" });
    await s.call("browser_click", { handle, selector: "role=button[name=/^view$/i] >> nth=0", timeout_ms: 15000 });
    const trash = await untilText(() => text(handle), (x) => x.includes("deleted song"));
    check(trash.includes("deleted song"), "skill: Recently deleted lists the item");
    await s.call("browser_click", { handle, selector: "role=button[name=/restore/i] >> nth=0" });
  });
  const restored = await untilText(() => api("GET", `/items/${mine.id}`, ben.token).catch(() => null), (x) => !!x && !x.deleted_at);
  check(!!restored && !restored.deleted_at, "skill: Restore brings it back");
  void B;
} finally {
  await s.stop();
}
