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
const OFFLINE = "Offline: phones and Screens aren't updating";
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, { title: TITLE, entries: [{ item_id: song.id }] });

const IPAD =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const SIZES = [
  { width: 768, height: 1024, ipad: true },
  { width: 820, height: 1180, ipad: true },
  { width: 1024, height: 768, ipad: false },
  { width: 1280, height: 800, ipad: false },
  { width: 1440, height: 900, ipad: false },
];

const measure = (page) =>
  page.locator("header").first().evaluate(
    (h, [title, offline]) => {
      const name = [...h.querySelectorAll("span")].find((s) => s.textContent === title);
      const shown = name.getBoundingClientRect();
      const clip = name.parentElement.getBoundingClientRect();
      const t = { left: shown.left, right: Math.min(shown.right, clip.right), top: shown.top, bottom: shown.bottom };
      const pill = [...h.querySelectorAll('[role="status"]')].find(
        (el) => el.getAttribute("aria-label") === offline || el.textContent === offline,
      );
      const boxes = [["title", t], ...(pill ? [["pill", pill.getBoundingClientRect()]] : [])];
      const hits = [];
      for (const el of h.querySelectorAll("button, a, input[type=range]")) {
        if (el.contains(name) || (pill && el.contains(pill))) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        for (const [what, b] of boxes) {
          if (r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom)
            hits.push(`${what} over ${el.getAttribute("aria-label") || el.textContent.trim()}`);
        }
      }
      if (pill) {
        const p = pill.getBoundingClientRect();
        if (p.left < t.right && t.left < p.right) hits.push("title over pill");
      }
      return { hits, titleWidth: Math.round(t.right - t.left), wide: h.scrollWidth > h.clientWidth + 1, pill: !!pill };
    },
    [TITLE, OFFLINE],
  );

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
  const bar = await measure(page);
  check(
    bar.hits.length === 0 && !bar.wide,
    `${width} px: Present's top bar does not overlap itself${bar.hits.length ? ` (${bar.hits.join(", ")})` : ""}`,
  );
  const cut = await page.evaluate(() => {
    const panel = [...document.querySelectorAll("aside")].at(-1).getBoundingClientRect();
    return [...document.querySelectorAll("main [style*='width']")]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.right > panel.left + 1).length;
  });
  check(cut === 0, `${width} px: no slide is cut off by the right-hand panel`);
  await page.screenshot({ path: `${out}narrow-${width}.png` });

  await ctx.setOffline(true);
  await page.getByRole("status", { name: OFFLINE }).waitFor({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);
  const off = await measure(page);
  check(
    off.pill && off.hits.length === 0 && !off.wide,
    `${width} px offline: the pill and the Set's name overlap nothing${off.hits.length ? ` (${off.hits.join(", ")})` : ""}`,
  );
  check(off.titleWidth >= 90, `${width} px offline: a readable part of the Set's name stays (${off.titleWidth} px)`);
  await page.screenshot({ path: `${out}narrow-${width}-offline.png` });
  await ctx.setOffline(false);
  await ctx.close();
}
await browser.close();
