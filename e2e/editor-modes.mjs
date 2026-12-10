import { readFileSync, existsSync } from "node:fs";
import { base, api, person, launch, signedInPage, check } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";

const LOG = process.env.OW_DEV_LOG;
const logStart = LOG && existsSync(LOG) ? readFileSync(LOG, "utf8").length : 0;
const p = await person(`modes-${Date.now()}@example.test`, "Modes");
const browser = await launch();
const { page } = await signedInPage(browser, p);
const did = [];
const step = async (label, fn) => {
  try {
    await fn();
    did.push(label);
  } catch (e) {
    check(false, `${label}: ${String(e).split("\n")[0].slice(0, 120)}`);
  }
  await page.waitForTimeout(700);
};
const version = async (id) => (await api("GET", `/items/${id}`, p.token)).version;
const content = async (id) => (await api("GET", `/items/${id}`, p.token)).content;

const song = await api("POST", `/workspaces/${p.ws}/items`, p.token, {
  kind: "song",
  title: "Modes",
  content: { slides: [{ id: "a", kind: "lyric", section: "Verse 1", lines: ["One (G)line here", "Two (C)line here", "Three line", "Four line"] }] },
});
await page.goto(`${base}/set/${song.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
check((await page.getByRole("switch", { name: "Chords" }).count()) === 0, "no Chords switch: the song's chords show by themselves");
await step("chords as numbers", () => page.getByRole("button", { name: /^numbers$/i }).click());
await step("chords as letters", () => page.getByRole("button", { name: /^letters$/i }).click());
await step("lines per slide +", () => page.locator("button:has(svg.lucide-plus)").first().click());
await page.screenshot({ path: new URL("./.shots/modes-after-lines.png", import.meta.url).pathname });
await step("table view", () => page.getByText("Table", { exact: true }).first().click());
await step("text view", () => page.getByText("Text", { exact: true }).first().click());
await step("call and response", async () => {
  await page.getByText("Standard", { exact: true }).first().click();
  await page.getByText("Call and Response", { exact: true }).last().click();
});
let c = await untilText(() => content(song.id), (x) => !!x.chords && x.songLayout === "response");
check(!!c.chords, "chords setting saved: " + JSON.stringify(c.chords));
check(c.songLayout === "response", "call and response saved: " + c.songLayout);
await step("multi-language", async () => {
  await page.getByText("Call and Response", { exact: true }).first().click();
  await page.getByText("Multi-Language", { exact: true }).last().click();
  await page.getByText("English", { exact: true }).first().click();
  await page.waitForTimeout(800);
  const confirm = page.getByRole("button", { name: /^(continue|switch|ok|yes|done)$/i });
  if (await confirm.count()) await confirm.first().click();
});
c = await untilText(() => content(song.id), (x) => x.songLayout === "multilang");
await page.screenshot({ path: new URL("./.shots/modes-multilang.png", import.meta.url).pathname });
check(c.songLayout === "multilang", "multi-language saved: " + c.songLayout + " langs=" + JSON.stringify(c.langs));
await step("back to standard", async () => {
  await page.getByText("Multi-Language", { exact: true }).first().click();
  await page.getByText("Standard", { exact: true }).last().click();
  await page.waitForTimeout(800);
  const confirm = page.getByRole("button", { name: /^(continue|switch|ok|yes)$/i });
  if (await confirm.count()) await confirm.first().click();
});
c = await untilText(() => content(song.id), (x) => !x.songLayout);
check(!c.songLayout, "back to standard saved (hidden grid kept: " + !!c.hiddenLangs + ")");
await step("song template serif + caps + top", async () => {
  await page.getByText(/^song template$/i).first().click();
  await page.getByText(/^serif$/i).first().click();
  await page.getByText(/^all caps$/i).first().click();
  await page.getByText(/^top$/i).first().click();
});
const me = await untilText(() => api("GET", "/me", p.token), (m) => {
  const t = m.workspaces[0].settings.songTemplate;
  return t?.textCase === "upper" && t?.position === "top";
});
const st = me.workspaces[0].settings.songTemplate;
check(st?.textCase === "upper" && st?.position === "top", "song template saved to the workspace: " + JSON.stringify(st));

const msg = await api("POST", `/workspaces/${p.ws}/items`, p.token, { kind: "message", title: "Message", content: { slides: [] } });
await page.goto(`${base}/set/${msg.id}`, { waitUntil: "networkidle" });
const v0 = await version(msg.id);
await step("add a point", async () => {
  await page.getByRole("button", { name: /add a point/i }).click();
  await page.waitForTimeout(500);
  const menu = page.locator("[role=menuitem]");
  if (await menu.count()) await menu.first().click();
});
await step("type in the point", async () => {
  const box = page.locator("textarea:visible, [contenteditable=true]:visible").first();
  await box.click();
  await page.keyboard.type("Grace is a gift");
});
await step("manual verse", () => page.getByRole("button", { name: /manual verse/i }).click());
const saved = await untilText(() => api("GET", `/items/${msg.id}`, p.token), (x) => x.version > v0 && x.content.slides.some((s) => s.kind === "point"));
c = saved.content;
check((await version(msg.id)) > v0 && c.slides.some((s) => s.kind === "point"), "message with a point saved: " + JSON.stringify(c.slides.map((s) => s.kind)));

const media = await api("POST", `/workspaces/${p.ws}/items`, p.token, { kind: "media", title: "Media", content: { slides: [] } });
await page.goto(`${base}/set/${media.id}`, { waitUntil: "networkidle" });
await step("add a YouTube video", async () => {
  const link = page.getByPlaceholder(/youtube|link|url/i).first();
  await link.fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await link.press("Enter");
});
await step("add an image", () =>
  page.locator("input[type=file]").first().setInputFiles(new URL("./photo.png", import.meta.url).pathname),
);
c = await untilText(() => content(media.id), (x) => x.slides.some((s) => s.kind === "video" && s.youtubeId === "dQw4w9WgXcQ") && x.slides.some((s) => s.kind === "image"));
check(c.slides.some((s) => s.kind === "video" && s.youtubeId === "dQw4w9WgXcQ"), "YouTube slide saved");
check(c.slides.some((s) => s.kind === "image"), "image slide saved");

const show = await api("POST", `/workspaces/${p.ws}/items`, p.token, {
  kind: "media",
  title: "Slideshow",
  content: { slides: ["m1", "m2", "m3"].map((id) => ({ id, kind: "image", imageUrl: "/og-image.png" })) },
});
const showSet = await api("POST", `/workspaces/${p.ws}/sets`, p.token, { title: "Slides", entries: [{ item_id: show.id }] });
const unfold = async () => {
  const fold = page.getByRole("button", { name: "Show the media functions" }).first();
  if (await fold.count()) await fold.click();
};
const autoShown = () =>
  page.getByRole("button", { name: "Longer auto advance" }).first().locator("xpath=../..").locator("input").first().inputValue();
await page.goto(`${base}/set/${show.id}`, { waitUntil: "networkidle" });
await step("auto advance 3s", async () => {
  await unfold();
  await page.getByRole("button", { name: "Longer auto advance" }).first().click();
  await page.getByRole("button", { name: "Longer auto advance" }).first().click();
});
c = await untilText(() => content(show.id), (x) => x.autoAdvanceMs === 3000);
check(c.autoAdvanceMs === 3000, "auto advance saved on the media Item: " + c.autoAdvanceMs);
await page.reload({ waitUntil: "networkidle" });
await unfold();
check((await autoShown().catch(() => "")) === "3", "auto advance is kept after a reload");
await page.goto(`${base}/present?gathering=${showSet.id}`, { waitUntil: "networkidle" });
await page.getByText("Slideshow").first().click();
await unfold();
check((await autoShown().catch(() => "")) === "3", "Present shows the chosen auto advance");
const liveAt = () => page.locator("p", { hasText: /Slideshow · \d/ }).first().innerText().catch(() => "");
await page.locator("main img, main [style*=background]").first().click();
await page.waitForFunction(() => /Slideshow · 1/i.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
await page.waitForFunction(() => /Slideshow · 2/i.test(document.body.innerText), null, { timeout: 6000 }).catch(() => {});
check(/· 2/.test(await liveAt()), "Present moves to the next slide by itself: " + (await liveAt()));

console.log("did:", did.join(", "));
if (LOG && existsSync(LOG)) {
  const lines = readFileSync(LOG, "utf8").slice(logStart).split("\n");
  const bad = lines.filter((l) => /" (400|422) /.test(l));
  check(bad.length === 0, "no save was refused by the content check" + (bad.length ? ": " + bad.slice(0, 3).join(" | ") : ""));
}
console.log("ERRORS", JSON.stringify(page.errors.filter((e) => !/youtube|ytimg|googlevideo|doubleclick/i.test(e))));
await browser.close();
