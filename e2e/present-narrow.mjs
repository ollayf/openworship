import { api, base, check, launch, out, person, signIn } from "./lib.mjs";

const ada = await person(`ada-narrow-${Date.now()}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "Amazing Grace",
  content: {
    slides: [1, 2, 3, 4].map((n) => ({ id: `s${n}`, kind: "lyric", section: `Verse ${n}`, lines: [`Line ${n}`] })),
  },
});
const TITLE = "Personal Sunday morning service";
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, { title: TITLE, entries: [{ item_id: song.id }] });

const IPAD =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const SIZES = [
  { width: 768, height: 1024, ipad: true },
  { width: 820, height: 1180, ipad: true },
  { width: 1024, height: 768, ipad: false },
  { width: 1440, height: 900, ipad: false },
];

const browser = await launch();
for (const { width, height, ipad } of SIZES) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    ...(ipad ? { userAgent: IPAD, hasTouch: true } : {}),
  });
  await signIn(ctx, ada);
  const page = await ctx.newPage();
  await page.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
  await page.getByText("Line 1").first().waitFor({ timeout: 15000 });
  const ask = page.getByRole("alertdialog").getByRole("button", { name: "Take control", exact: true });
  await ask.click({ timeout: 4000 }).catch(() => {});
  await page.getByRole("button", { name: "End session", exact: true }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1000);
  const bar = await page.locator("header").first().evaluate((h, title) => {
    const name = [...h.querySelectorAll("span")].find((s) => s.textContent === title);
    const shown = name.getBoundingClientRect();
    const clip = name.parentElement.getBoundingClientRect();
    const t = { left: shown.left, right: Math.min(shown.right, clip.right), top: shown.top, bottom: shown.bottom };
    const hits = [...h.querySelectorAll("button, a, input[type=range]")]
      .filter((el) => !el.contains(name))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.left < t.right && t.left < r.right && r.top < t.bottom && t.top < r.bottom)
      .map(({ el }) => el.getAttribute("aria-label") || el.textContent.trim());
    return { hits, wide: h.scrollWidth > h.clientWidth + 1 };
  }, TITLE);
  check(
    bar.hits.length === 0 && !bar.wide,
    `${width} px: Present's top bar does not overlap itself${bar.hits.length ? ` (over ${bar.hits.join(", ")})` : ""}`,
  );
  const cut = await page.evaluate(() => {
    const panel = [...document.querySelectorAll("aside")].at(-1).getBoundingClientRect();
    return [...document.querySelectorAll("main [style*='width']")]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.right > panel.left + 1).length;
  });
  check(cut === 0, `${width} px: no slide is cut off by the right-hand panel`);
  await page.screenshot({ path: `${out}narrow-${width}.png` });
  await ctx.close();
}
await browser.close();
