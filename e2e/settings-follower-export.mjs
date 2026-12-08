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
const previewWhite = () => {
  const label = [...document.querySelectorAll("aside div")].find((d) => d.textContent.trim() === "Output preview");
  const front = [...(label?.nextElementSibling?.querySelectorAll(".isolate > div") ?? [])].find((l) => l.style.opacity === "1");
  return !!front?.querySelector(".bg-white");
};
await A.page.waitForFunction(previewWhite, null, { timeout: 15000 }).catch(() => {});
check(await A.page.evaluate(previewWhite), "the Output preview turns white with the background, no reload");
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

const fadeShown = (page) =>
  page.getByRole("button", { name: "Longer slide fade" }).first().locator("xpath=../..").locator("input").first().inputValue();
for (let i = 0; i < 3; i++) await A.page.getByRole("button", { name: "Longer slide fade" }).first().click();
const fadeMe = await untilText(() => api("GET", "/me", ada.token), (m) =>
  m.workspaces.find((w) => w.kind === "personal").settings.fadeMs === 300,
);
check(fadeMe.workspaces.find((w) => w.kind === "personal").settings.fadeMs === 300, "a longer slide fade is saved to the workspace");
await A.page.reload({ waitUntil: "networkidle" });
check((await fadeShown(A.page)) === "0.3", "the slide fade is kept after a reload");
const fadeOther = await signedInPage(browser, ada);
await fadeOther.page.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
const askedOther = fadeOther.page.getByRole("alertdialog").getByRole("button", { name: "Take control", exact: true });
await askedOther.waitFor({ timeout: 15000 });
check(
  (await fadeOther.page.getByRole("alertdialog").innerText()).includes("This Set is being presented from another computer."),
  "a second computer opening Present on a Set that is being presented is asked first",
);
await askedOther.click();
await fadeOther.page.waitForFunction(() => localStorage.getItem("fade-ms-v1") === "300", null, { timeout: 15000 }).catch(() => {});
check((await fadeShown(fadeOther.page)) === "0.3", "another device opens with the saved slide fade");
await fadeOther.ctx.close();

await api("POST", "/workspaces", ada.token, { name: "Look Church" });
const deviceBackground = (page) => page.evaluate(() => localStorage.getItem("background-v1") ?? "");
const isWhite43 = (s) => s.includes('"white"') && s.includes("4:3");
const isPlain = (s) => s.includes('"black"') && !s.includes("4:3");
const untilBackground = (page, white) =>
  page
    .waitForFunction(
      (w) => {
        const s = localStorage.getItem("background-v1") ?? "";
        return w ? s.includes('"white"') && s.includes("4:3") : s.includes('"black"') && !s.includes("4:3");
      },
      white,
      { timeout: 15000 },
    )
    .catch(() => {});
const switchTo = async (page, name) => {
  await page.getByTitle("Switch group").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};
await A.page.goto(base + "/", { waitUntil: "networkidle" });
await switchTo(A.page, "Look Church");
await untilBackground(A.page, false);
let seen = await deviceBackground(A.page);
check(isPlain(seen), "a Group that saved nothing shows the default background, not Personal's: " + seen);
await A.page.reload({ waitUntil: "networkidle" });
await untilBackground(A.page, false);
seen = await deviceBackground(A.page);
check(isPlain(seen), "after a reload the Group still shows its own background: " + seen);
await switchTo(A.page, "Personal");
await untilBackground(A.page, true);
seen = await deviceBackground(A.page);
check(isWhite43(seen), "switching back shows Personal's saved background: " + seen);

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

console.log("ERRORS", JSON.stringify([...A.page.errors, ...other.page.errors, ...P.page.errors]));
await browser.close();
