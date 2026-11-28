import { readFileSync, existsSync } from "node:fs";
import { base, api, person, launch, signedInPage, check } from "./lib.mjs";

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
await step("chords on", () => page.locator("[role=switch]").first().click());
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
await page.waitForTimeout(1500);
let c = await content(song.id);
check(!!c.chords, "chords setting saved: " + JSON.stringify(c.chords));
check(c.songLayout === "response", "call and response saved: " + c.songLayout);
await step("multi-language", async () => {
  await page.getByText("Call and Response", { exact: true }).first().click();
  await page.getByText("Multi-Language", { exact: true }).last().click();
  await page.waitForTimeout(800);
  await page.getByText("English", { exact: true }).first().click();
  await page.waitForTimeout(800);
  const confirm = page.getByRole("button", { name: /^(continue|switch|ok|yes|done)$/i });
  if (await confirm.count()) await confirm.first().click();
});
await page.waitForTimeout(1500);
await page.screenshot({ path: new URL("./.shots/modes-multilang.png", import.meta.url).pathname });
c = await content(song.id);
check(c.songLayout === "multilang", "multi-language saved: " + c.songLayout + " langs=" + JSON.stringify(c.langs));
await step("back to standard", async () => {
  await page.getByText("Multi-Language", { exact: true }).first().click();
  await page.getByText("Standard", { exact: true }).last().click();
  await page.waitForTimeout(800);
  const confirm = page.getByRole("button", { name: /^(continue|switch|ok|yes)$/i });
  if (await confirm.count()) await confirm.first().click();
});
await page.waitForTimeout(1500);
c = await content(song.id);
check(!c.songLayout, "back to standard saved (hidden grid kept: " + !!c.hiddenLangs + ")");
await step("song template serif + caps + top", async () => {
  await page.getByText(/^song template$/i).first().click();
  await page.waitForTimeout(500);
  await page.getByText(/^serif$/i).first().click();
  await page.getByText(/^all caps$/i).first().click();
  await page.getByText(/^top$/i).first().click();
});
await page.waitForTimeout(1500);
const me = await api("GET", "/me", p.token);
const st = me.workspaces[0].settings.songTemplate;
check(st?.textCase === "upper" && st?.position === "top", "song template saved to the workspace: " + JSON.stringify(st));

const msg = await api("POST", `/workspaces/${p.ws}/items`, p.token, { kind: "message", title: "Message", content: { slides: [] } });
await page.goto(`${base}/set/${msg.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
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
await page.waitForTimeout(2000);
c = await content(msg.id);
check((await version(msg.id)) > v0 && c.slides.some((s) => s.kind === "point"), "message with a point saved: " + JSON.stringify(c.slides.map((s) => s.kind)));

const media = await api("POST", `/workspaces/${p.ws}/items`, p.token, { kind: "media", title: "Media", content: { slides: [] } });
await page.goto(`${base}/set/${media.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
await step("add a YouTube video", async () => {
  const link = page.getByPlaceholder(/youtube|link|url/i).first();
  await link.fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await link.press("Enter");
});
await step("add an image", () =>
  page.locator("input[type=file]").first().setInputFiles(new URL("./photo.png", import.meta.url).pathname),
);
await page.waitForTimeout(3500);
c = await content(media.id);
check(c.slides.some((s) => s.kind === "video" && s.youtubeId === "dQw4w9WgXcQ"), "YouTube slide saved");
check(c.slides.some((s) => s.kind === "image"), "image slide saved");

console.log("did:", did.join(", "));
if (LOG && existsSync(LOG)) {
  const lines = readFileSync(LOG, "utf8").slice(logStart).split("\n");
  const bad = lines.filter((l) => /" (400|422) /.test(l));
  check(bad.length === 0, "no save was refused by the content check" + (bad.length ? ": " + bad.slice(0, 3).join(" | ") : ""));
}
console.log("ERRORS", JSON.stringify(page.errors.filter((e) => !/youtube|ytimg|googlevideo|doubleclick/i.test(e))));
await browser.close();
