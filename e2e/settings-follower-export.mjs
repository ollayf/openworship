import { base, out, api, person, launch, signedInPage, btns, check, untilBody } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";
const ada = await person(`ada-${Date.now()}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, { kind: "song", title: "Amazing Grace", content: { slides: [
  { id: "s1", kind: "lyric", section: "Verse 1", lines: ["Amazing (G)grace how sweet the sound"] }], chords: { key: "G", display: "letters" } } });
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, { title: "Sunday", entries: [{ item_id: song.id }] });
const browser = await launch();
const A = await signedInPage(browser, ada);
await A.page.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
await A.page.getByText("Background", { exact: true }).first().click();
await A.page.getByText("White", { exact: true }).first().click();
await A.page.getByText("4:3", { exact: true }).first().click();
const me = await untilText(() => api("GET", "/me", ada.token), (m) => {
  const b = m.workspaces.find((w) => w.kind === "personal").settings.background;
  return b?.bg === "white" && b?.aspect === "4:3";
});
const bg = me.workspaces.find((w) => w.kind === "personal").settings.background;
check(bg?.bg === "white" && bg?.aspect === "4:3", "background saved to the workspace: " + JSON.stringify(bg));
const other = await signedInPage(browser, ada);
await other.page.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
await other.page
  .waitForFunction(() => {
    const s = localStorage.getItem("background-v1");
    return s?.includes('"white"') && s.includes("4:3");
  }, null, { timeout: 15000 })
  .catch(() => {});
const stored = await other.page.evaluate(() => localStorage.getItem("background-v1"));
check(stored?.includes('"white"') && stored.includes("4:3"), "another device opens with the saved background: " + stored);

const link = await api("PUT", `/sets/${set.id}/link`, ada.token);
const F = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const fp = await F.newPage();
await fp.goto(`${base}/follow/${link.code}`, { waitUntil: "networkidle" });
await untilBody(fp, "amazing", "grace");
await fp.screenshot({ path: out + "s7-follow.png" });
const ftext = (await fp.locator("body").innerText()).toLowerCase();
check(ftext.includes("amazing") && ftext.includes("grace"), "follower sees the set without an account");
await fp.locator("button").first().click();
await fp.getByRole("switch", { name: /chords/i }).first().click().catch(async () => fp.getByText(/chords/i).first().click());
await fp.waitForTimeout(400);
await fp.keyboard.press("Escape");
await fp.waitForFunction(() => /\bG\b/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
await fp.screenshot({ path: out + "s7-follow-chords.png" });
check(/\bG\b/.test(await fp.locator("body").innerText()), "follower can switch chords on");

const P = await signedInPage(browser, ada, { width: 390, height: 844 });
await P.page.goto(base + "/", { waitUntil: "networkidle" });
await untilBody(P.page, "Sunday");
await P.page.screenshot({ path: out + "s7-phone-home.png" });
check((await P.page.locator("body").innerText()).includes("Sunday"), "phone home shows the gathering");

await A.page.goto(base + "/", { waitUntil: "networkidle" });
const [download] = await Promise.all([
  A.page.waitForEvent("download", { timeout: 15000 }).catch(() => null),
  (async () => {
    await A.page.locator('[aria-label="Edit catalogue"]').click().catch(()=>{});
    await A.page.waitForTimeout(500);
    await A.page.getByText("Amazing Grace").last().click();
    await A.page.waitForTimeout(300);
    const exp = A.page.locator('button[aria-label="Export selected items"]');
    console.log("export enabled", await exp.isEnabled());
    await exp.click();
    await A.page.getByRole("button", { name: /download/i }).first().waitFor({ timeout: 15000 }).catch(() => {});
    await A.page.screenshot({ path: out + "s7-export-confirm.png" });
    await A.page.getByRole("button", { name: /download/i }).first().click().catch((e) => console.log("no download button", String(e).slice(0, 100)));
  })(),
]);
if (download) {
  const path = out + "export.phyto";
  await download.saveAs(path);
  const { readFileSync } = await import("node:fs");
  const file = JSON.parse(readFileSync(path, "utf8"));
  check(file.version === 2 && file.sets.length === 1 && file.sets[0].chords?.key === "G", "export writes a .phyto file with the selected song and its chords");
} else check(false, "export produced a download");
console.log("ERRORS", JSON.stringify([...A.page.errors, ...other.page.errors, ...P.page.errors]));
await browser.close();
