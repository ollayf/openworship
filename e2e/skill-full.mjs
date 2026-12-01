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
    await wait(4000);
    return handle;
  }
  const { handle } = await s.call("browser_open", { url: `${base}/login`, purpose: "sign in" });
  await wait(1200);
  await s.call("browser_type", { handle, selector: "input[type=email]", text: email });
  await s.call("browser_click", { handle, selector: "role=button[name=/sign in/i]" });
  await wait(2000);
  return handle;
};
const signOut = async (handle) => {
  await s.call("browser_click", { handle, selector: "role=button[name=/^sign out$/i]" });
  await wait(600);
  const t = await text(handle);
  if (t.includes("sign out")) await s.call("browser_click", { handle, selector: "role=button[name=/^sign out$/i] >> nth=-1" }).catch(() => {});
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
  check((await text(A)).includes("sunday"), "skill: home lists the set");
  await s.call("browser_click", { handle: A, selector: '[aria-label="Go live"] >> nth=0' });
  await wait(800);
  await s.call("browser_click", { handle: A, selector: "role=button[name=/^go live$/i] >> nth=-1" });
  await wait(2000);
  const live = (await api("GET", `/workspaces/${ada.ws}/sets`, ada.token))[0];
  check(!!live.live && !!live.link, "skill: Go live starts a session and switches the set link on");
  const t = await text(A);
  check(t.includes("/screen/") && t.includes("/follow/"), "skill: share dialog shows screen and follower links");
  const shot = await s.call("browser_screenshot", { handle: A });
  console.log("SHOT", shot.screenshot_path);

  const { handle: S } = await s.call("browser_open", { url: live.live.screen_url, purpose: "screen" });
  await wait(1500);
  await s.call("browser_click", { handle: S, selector: "role=button[name=/close/i]" }).catch(() => {});
  const { handle: P } = await s.call("browser_open", { url: `${base}/present?gathering=${set.id}`, purpose: "operator" });
  await wait(2000);
  await s.call("browser_click", { handle: P, selector: "text=Amazing grace how sweet the sound >> nth=0" });
  await wait(2500);
  check((await text(S)).includes("amazing grace how sweet"), "skill: screen shows the slide the operator clicks");
  await s.call("browser_click", { handle: P, selector: "text=My chains are gone >> nth=0" });
  await wait(2500);
  check((await text(S)).includes("my chains are gone"), "skill: screen follows the next slide");
  console.log("SHOT", (await s.call("browser_screenshot", { handle: S })).screenshot_path);

  const { handle: F } = await s.call("browser_open", { url: `${base}/follow/${live.link.code}`, purpose: "follower" });
  await wait(2000);
  const ft = await text(F);
  check(ft.includes("amazing grace") && ft.includes("my chains are gone"), "skill: follower page shows the whole set");

  await s.call("browser_click", { handle: P, selector: "[aria-label='End session'], role=button[name=/end session/i] >> nth=0" }).catch(() => {});
  await api("POST", `/live/${live.live.id}/end`, ada.token).catch(() => {});
  await wait(2500);
  check((await text(S)).includes("ended"), "skill: ending the session tells the screen");

  const g = await api("POST", "/workspaces", ada.token, { name: "Skill Church" });
  const inv = await api("POST", `/workspaces/${g.id}/invitations`, ada.token, { role: "member" });
  await api("POST", `/workspaces/${g.id}/items`, ada.token, { kind: "song", title: "Group Hymn", content: { slides: [] } });
  await s.call("browser_open", { url: `${base}/`, purpose: "home" }).then(async ({ handle }) => { await wait(1500); await signOut(handle); });
  const B = await signIn(benEmail, "Ben");
  await s.call("browser_open", { url: `${base}/join/${inv.code}`, purpose: "join" }).then(async ({ handle }) => {
    const invite = await untilText(() => text(handle), (t) => t.includes("join skill church"));
    check(invite.includes("join skill church"), "skill: invite link shows the group");
    await s.call("browser_click", { handle, selector: "role=button[name=/^join$/i]" });
    const joined = await untilText(() => text(handle), (t) => t.includes("group hymn"));
    check(joined.includes("group hymn"), "skill: after joining, the group's catalogue shows");
  });

  const ben = await person(benEmail, "Ben");
  const mine = await api("POST", `/workspaces/${ben.ws}/items`, ben.token, { kind: "song", title: "Deleted Song", content: { slides: [] } });
  await api("DELETE", `/items/${mine.id}`, ben.token);
  await s.call("browser_open", { url: `${base}/`, purpose: "trash" }).then(async ({ handle }) => {
    await wait(1500);
    await s.call("browser_click", { handle, selector: "role=button[name=/skill church/i] >> nth=0" }).catch(() => {});
    await wait(400);
    await s.call("browser_click", { handle, selector: "role=menuitem[name=/personal/i] >> nth=0" }).catch(() => {});
    await wait(1500);
    await s.call("browser_click", { handle, selector: "role=button[name=/^settings$/i]" });
    await wait(600);
    await s.call("browser_click", { handle, selector: "role=button[name=/^view$/i] >> nth=0" });
    await wait(1000);
    check((await text(handle)).includes("deleted song"), "skill: Recently deleted lists the item");
    await s.call("browser_click", { handle, selector: "role=button[name=/restore/i] >> nth=0" });
    await wait(1500);
  });
  const restored = await api("GET", `/items/${mine.id}`, ben.token).catch(() => null);
  check(!!restored && !restored.deleted_at, "skill: Restore brings it back");
  void B;
} finally {
  await s.stop();
}
