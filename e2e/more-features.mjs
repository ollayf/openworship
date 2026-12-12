import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const { PDFDocument, StandardFonts } = createRequire(import.meta.url)("../frontend/node_modules/pdf-lib");
import { base, api, person, launch, signedInPage, check } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";

const LOG = process.env.OW_DEV_LOG;
const logStart = LOG && existsSync(LOG) ? readFileSync(LOG, "utf8").length : 0;
const p = await person(`more-${Date.now()}@example.test`, "More");
const browser = await launch();
const { page } = await signedInPage(browser, p);

const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= 3; i++) pdf.addPage([640, 360]).drawText(`Page ${i}`, { x: 50, y: 180, size: 48, font });
const pdfPath = new URL("./.shots/three.pdf", import.meta.url).pathname;
writeFileSync(pdfPath, await pdf.save());
const media = await api("POST", `/workspaces/${p.ws}/items`, p.token, { kind: "media", title: "Deck", content: { slides: [] } });
await page.goto(`${base}/set/${media.id}`, { waitUntil: "networkidle" });
await page.locator('label:has-text("Drop images") input[type="file"]').setInputFiles(pdfPath);
await page.getByText("Slides (3)").waitFor({ timeout: 120000 }).catch(() => {});
let c = await untilText(
  async () => (await api("GET", `/items/${media.id}`, p.token)).content,
  (x) => x.slides.length === 3 && x.slides.every((s) => s.kind === "image" && s.imageUrl.startsWith("/api/media/files/")),
);
check(c.slides.length === 3 && c.slides.every((s) => s.kind === "image" && s.imageUrl.startsWith("/api/media/files/")), "PDF import: 3 pages became 3 uploaded image slides");

const scr = await api("POST", `/workspaces/${p.ws}/items`, p.token, { kind: "scripture", title: "New Scripture", content: { slides: [] } });
await page.goto(`${base}/set/${scr.id}`, { waitUntil: "networkidle" });
await page.locator('div.pill[tabindex="0"]', { hasText: /^(NIV|ESV)$/ }).first().click();
await page.locator("input:visible").last().fill("KJV");
await page.getByText(/^KJV/).first().click();
await page.getByPlaceholder(/john 3/i).first().fill("John 3:16-17");
await page.getByRole("button", { name: /^import$/i }).click();
await page.waitForTimeout(5000);
await page.getByRole("button", { name: /^settings$/i }).click();
await page.getByLabel("Reference per slide").first().click();
await page.waitForTimeout(500);
await page.keyboard.press("Escape");
c = await untilText(
  async () => (await api("GET", `/items/${scr.id}`, p.token)).content,
  (x) => x.slides.length >= 2 && JSON.stringify(x.slides).includes("God so loved") && x.refPerSlide === true && x.slides.every((s) => s.verses),
);
check(c.slides.length >= 2 && JSON.stringify(c.slides).includes("God so loved"), "scripture passage imported: " + c.slides.length + " verse slides");
check(c.refPerSlide === true && c.slides.every((s) => s.verses), "Reference per slide saved with each slide's verses");

const song = await api("POST", `/workspaces/${p.ws}/items`, p.token, { kind: "song", title: "Hide me", content: { slides: [
  { id: "a", kind: "lyric", section: "Verse 1", lines: ["Verse words"] },
  { id: "b", kind: "lyric", section: "Chorus", lines: ["Chorus words"] }] } });
const set = await api("POST", `/workspaces/${p.ws}/sets`, p.token, { title: "Sunday", entries: [{ item_id: song.id }] });
await page.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
await page.locator('[aria-label="Arrange sections"]').first().click();
await page.waitForTimeout(800);
await page.getByText("Verse 1", { exact: true }).first().locator("xpath=..").locator("button, svg").last().click();
await page.waitForTimeout(500);
await page.locator('[aria-label="Done arranging"]').first().click();
const saved = await untilText(
  () => api("GET", `/sets/${set.id}`, p.token),
  (x) => (x.entries[0].arrangement ?? []).filter((k) => !k.startsWith("§")).join() === "Chorus#0",
);
const e0 = saved.entries[0];
check((e0.arrangement ?? []).filter((k) => !k.startsWith("§")).join() === "Chorus#0", "the arrangement is saved on the set's entry: " + JSON.stringify(e0.arrangement ?? e0.hidden_sections));
const F = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const sheetUrl = (await untilText(() => api("GET", `/sets/${set.id}`, p.token), (x) => !!x.live)).live.sheet_url;
await F.goto(base + new URL(sheetUrl).pathname, { waitUntil: "networkidle" });
await F.waitForFunction(
  () => {
    const t = document.body.innerText;
    return t.includes("Chorus words") !== t.includes("Verse words");
  },
  null,
  { timeout: 15000 },
).catch(() => {});
const ft = await F.locator("body").innerText();
check(ft.includes("Chorus words") !== ft.includes("Verse words"), "the follower view follows the arrangement");

if (LOG && existsSync(LOG)) {
  const bad = readFileSync(LOG, "utf8").slice(logStart).split("\n").filter((l) => /" (400|422) /.test(l));
  check(bad.length === 0, "no request refused" + (bad.length ? ": " + bad.slice(0, 3).join(" | ") : ""));
}
console.log("ERRORS", JSON.stringify(page.errors));
await browser.close();
