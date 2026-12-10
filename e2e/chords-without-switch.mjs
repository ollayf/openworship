import { base, out, api, person, launch, signedInPage, check } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";

const p = await person(`chords-${Date.now()}@example.test`, "Chords");
const browser = await launch();
const item = (id) => api("GET", `/items/${id}`, p.token);
const makeSong = (title, lines) =>
  api("POST", `/workspaces/${p.ws}/items`, p.token, {
    kind: "song",
    title,
    content: { slides: lines.length ? [{ id: "a", kind: "lyric", section: "Verse 1", lines }] : [] },
  });
const NOTICE = "No chords yet";
const LINES = [
  "This song has no chords yet. To add one, type it in round brackets just before the word it lands on.",
  "Pasting a chord sheet with the chords above the words works too: they are picked up by themselves.",
];

const old = await api("POST", `/workspaces/${p.ws}/items`, p.token, {
  kind: "song",
  title: "Switched Off",
  content: {
    slides: [{ id: "a", kind: "lyric", lines: ["Amazing (G)grace how (C)sweet the sound"] }],
    chords: { key: "G", display: "letters", hidden: true },
  },
});
check(
  JSON.stringify(old.content.chords) === JSON.stringify({ key: "G", display: "letters" }),
  `an old Chords switch is accepted and not kept: ${JSON.stringify(old.content.chords)}`,
);

const desk = await signedInPage(browser, p);
const page = desk.page;
await desk.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
const box = () => page.locator("textarea:visible").first();
const notice = () => page.getByRole("region", { name: NOTICE });
const paste = async (text) => {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.keyboard.press("ControlOrMeta+V");
};

await page.goto(`${base}/set/${old.id}`, { waitUntil: "networkidle" });
await box().waitFor({ timeout: 15000 });
check((await page.getByRole("switch", { name: "Chords" }).count()) === 0, "the song editor has no Chords switch");
check(await page.getByRole("button", { name: "letters", exact: true }).isVisible(), "a song with chords shows letters and numbers by itself");
check(await page.getByRole("button", { name: "Hide the chord sheet" }).isVisible(), "a song with chords shows the Chord sheet");
check((await box().inputValue()).split("\n")[0].trim().startsWith("G"), "the box shows the chords as a row above the words");
check((await notice().count()) === 0, "a song with chords shows no notice");

const bare = await makeSong("No Chords", ["Amazing grace how sweet the sound", "That saved a wretch like me"]);
await page.evaluate(() => localStorage.removeItem("no-chords-notice-v1"));
await page.goto(`${base}/set/${bare.id}`, { waitUntil: "networkidle" });
await notice().waitFor({ timeout: 15000 }).catch(() => {});
const words = (await notice().innerText().catch(() => "")).replace(/\s+/g, " ");
check(await notice().isVisible(), "a song without chords shows the notice");
check(LINES.every((l) => words.includes(l)), `the notice says how to add chords: ${words}`);
check(words.includes("(G)Amazing (C)grace"), "the notice shows the typed example");
check(/It shows\s*G\s*Amazing\s*C\s*grace/i.test(await notice().innerText().catch(() => "")), "the notice shows the chords above the words");
check((await page.getByRole("button", { name: "letters", exact: true }).count()) === 0, "no letters or numbers without chords");
await page.screenshot({ path: out + "chords-notice.png" });

await box().click();
await page.keyboard.press("ControlOrMeta+ArrowUp");
await page.keyboard.type("(D)");
const typed = await untilText(() => item(bare.id), (x) => x.content.slides.some((s) => s.lines.some((l) => l.includes("(D)"))) && !!x.content.chords);
check(JSON.stringify(typed.content.chords) === JSON.stringify({ key: "D", display: "letters" }), `a typed chord shows at once with its key: ${JSON.stringify(typed.content.chords)}`);
check((await notice().count()) === 0, "the notice goes once a chord is typed");
check(await page.getByRole("button", { name: "numbers", exact: true }).isVisible(), "letters and numbers show once a chord is typed");

await box().fill("Amazing grace how sweet the sound\nThat saved a wretch like me");
await untilText(() => item(bare.id), (x) => !x.content.slides.some((s) => s.lines.some((l) => l.includes("("))));
await notice().waitFor({ timeout: 5000 }).catch(() => {});
check(await notice().isVisible(), "deleting the last chord brings the notice back");

await page.getByRole("button", { name: "Don’t show again" }).click();
check((await notice().count()) === 0, "Don't show again hides the notice");
await page.reload({ waitUntil: "networkidle" });
await box().waitFor({ timeout: 15000 });
check((await notice().count()) === 0, "the notice stays hidden after a reload on this device");
await page.screenshot({ path: out + "chords-notice-dismissed.png" });
await page.evaluate(() => localStorage.removeItem("no-chords-notice-v1"));

const FOUR = "One line\nTwo line\nThree line\nFour line";
for (const [per, slides] of [[1, 4], [2, 2], [4, 1]]) {
  const s = await makeSong(`Paste ${per}`, []);
  await page.evaluate((n) => localStorage.setItem("phyto_lines_per_slide", String(n)), per);
  await page.goto(`${base}/set/${s.id}`, { waitUntil: "networkidle" });
  await box().click();
  await paste(FOUR);
  const got = await untilText(() => item(s.id), (x) => x.content.slides.length === slides);
  check(got.content.slides.length === slides, `pasted lyrics at Lines per slide ${per} make ${slides} slides: ${JSON.stringify(got.content.slides.map((x) => x.lines))}`);
}

{
  const s = await makeSong("Paste breaks", []);
  await page.evaluate(() => localStorage.setItem("phyto_lines_per_slide", "1"));
  await page.goto(`${base}/set/${s.id}`, { waitUntil: "networkidle" });
  await box().click();
  await paste("One line\nTwo line\nThree line\n---\nFour line");
  const got = await untilText(() => item(s.id), (x) => x.content.slides.length === 2);
  check(
    JSON.stringify(got.content.slides.map((x) => x.lines)) === JSON.stringify([["One line", "Two line", "Three line"], ["Four line"]]),
    `pasted text with its own --- keeps those breaks: ${JSON.stringify(got.content.slides.map((x) => x.lines))}`,
  );
}

{
  const s = await makeSong("Typed", []);
  await page.evaluate(() => localStorage.setItem("phyto_lines_per_slide", "2"));
  await page.goto(`${base}/set/${s.id}`, { waitUntil: "networkidle" });
  await box().click();
  await page.keyboard.type(FOUR);
  const got = await untilText(() => item(s.id), (x) => x.content.slides.flatMap((y) => y.lines).length === 4);
  check(got.content.slides.length === 1, `typed lines stay as typed: ${JSON.stringify(got.content.slides.map((x) => x.lines))}`);
}

{
  const s = await makeSong("Search", []);
  await page.goto(`${base}/set/${s.id}`, { waitUntil: "networkidle" });
  await page.getByLabel("Search for a song").fill("10,000 reasons");
  await page.getByLabel("Search for a song").press("Enter");
  const result = page.getByRole("button", { name: /^10,000 Reasons/ }).first();
  await result.waitFor({ timeout: 15000 }).catch(() => {});
  await result.click();
  const got = await untilText(() => item(s.id), (x) => !!x.content.chords);
  check(JSON.stringify(got.content.chords) === JSON.stringify({ key: "G", display: "letters" }), `a song from search keeps its key with no switch: ${JSON.stringify(got.content.chords)}`);
  check(await page.getByRole("button", { name: "letters", exact: true }).isVisible(), "a song from search shows its chords at once");
  check((await box().inputValue()).includes("(") === false && /^\s*C\s+G\s*$/m.test(await box().inputValue()), "the box shows the search song's chords as rows");
}

const set = await api("POST", `/workspaces/${p.ws}/sets`, p.token, { title: "Chord Sunday", entries: [{ item_id: old.id }] });
const live = await api("POST", `/sets/${set.id}/live`, p.token).catch(() => null);
if (live?.sheet_url) {
  const F = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const fp = await F.newPage();
  await fp.goto(base + new URL(live.sheet_url).pathname, { waitUntil: "networkidle" });
  await fp.waitForFunction(() => /amazing/i.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  await fp.waitForTimeout(500);
  await fp.screenshot({ path: out + "chords-sheet-default.png" });
  check(/\bG\b/.test(await fp.locator("body").innerText()) && /\bC\b/.test(await fp.locator("body").innerText()), "the Sheet page shows chords to a reader who never chose");
  await F.close();
  await api("POST", `/live/${live.id}/end`, p.token);
} else {
  check(false, "the Sheet page: no link to open");
}

const phone = await signedInPage(browser, p, { width: 390, height: 844 });
await phone.page.goto(`${base}/set/${bare.id}`, { waitUntil: "networkidle" });
const chordsTab = phone.page.getByRole("button", { name: "Chords", exact: true });
await chordsTab.waitFor({ timeout: 15000 }).catch(() => {});
check(await chordsTab.isVisible(), "phone: a song without chords has a Chords tab");
await chordsTab.click();
const phoneNotice = phone.page.getByRole("region", { name: NOTICE });
await phoneNotice.waitFor({ timeout: 5000 }).catch(() => {});
check(await phoneNotice.isVisible(), "phone: the Chords tab holds the notice");
check((await phone.page.getByRole("switch", { name: "C" }).count()) === 0, "phone: no C switch");
await phone.page.screenshot({ path: out + "chords-notice-phone.png" });
await phone.page.getByRole("button", { name: "Don’t show again" }).click();
await phone.page.waitForTimeout(300);
check((await chordsTab.count()) === 0, "phone: once dismissed, a song without chords has no Chords tab");

console.log("ERRORS", JSON.stringify([...page.errors, ...phone.page.errors]));
await browser.close();
