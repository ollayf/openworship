import { startSkill, pageText, untilText } from "./browser-skill.mjs";
import { api, base, person, check, supabaseMode, ensureAccount, loginLink } from "./lib.mjs";

const s = startSkill();
await s.init();
process.on("exit", () => s.stop());
try {
console.log("status", JSON.stringify(await s.call("browser_status")).slice(0, 160));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const email = `walk-${Date.now()}@example.test`;
await ensureAccount(email, "Walk");
const { handle } = await s.call("browser_open", { url: supabaseMode ? await loginLink(email) : `${base}/login`, purpose: "OpenWorship walkthrough" });
await wait(supabaseMode ? 4000 : 1500);
if (!supabaseMode) {
  await s.call("browser_type", { handle, selector: "input[type=email]", text: email });
  await s.call("browser_click", { handle, selector: "role=button[name=/sign in/i]" });
  await wait(2500);
}
let snap = await s.call("browser_snapshot", { handle });
check(pageText(snap).includes("new item") && pageText(snap).includes("new set"), "signed in through the login page; landing offers New item / New set");
const shot1 = await s.call("browser_screenshot", { handle });
console.log("SHOT", shot1.screenshot_path);

const me = await person(email, "Walk");
await s.call("browser_click", { handle, selector: "role=button[name=/new item/i]" });
await wait(500);
await s.call("browser_click", { handle, selector: "role=menuitem[name=/new song/i]" });
await wait(1500);
await s.call("browser_type", { handle, selector: "textarea", text: "Verse 1\nAmazing grace how sweet the sound\nThat saved a wretch like me" });
await wait(2500);
let items = await api("GET", `/workspaces/${me.ws}/items`, me.token);
check(items.length === 1 && JSON.stringify(items[0].content).includes("Amazing grace"), "song typed through the skill is saved to the backend");

await s.call("browser_open", { url: `${base}/`, purpose: "home" }).then(async (r) => {
  const home = (t) => t.includes("sets") && t.includes("catalogue") && t.includes("new song");
  const t = await untilText(async () => pageText(await s.call("browser_snapshot", { handle: r.handle })), home);
  check(home(t), "home shows Sets and Catalogue with the new song");
  await s.call("browser_click", { handle: r.handle, selector: "role=button[name=/^new$/i] >> nth=0" });
  await wait(2000);
  const sets = await api("GET", `/workspaces/${me.ws}/sets`, me.token);
  check(sets.length === 1, "New set button creates a set on the backend");
  await s.call("browser_screenshot", { handle: r.handle }).then((x) => console.log("SHOT", x.screenshot_path));
  await s.call("browser_release_tab", { handle: r.handle });
});

await s.call("browser_release_tab", { handle });
} finally {
  await s.stop();
}
