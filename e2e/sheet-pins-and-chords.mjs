import { base, out, api, person, launch, check, untilBody } from "./lib.mjs";

const ada = await person(`ada-${Date.now()}@example.test`, "Ada");
const lines = (word, n) => Array.from({ length: n }, (_, i) => `(G)${word} line ${i + 1}`);
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "10,000 Reasons",
  content: {
    slides: [
      {
        id: "v1",
        kind: "lyric",
        section: "Verse 1",
        lines: [
          "(C2)Let me be (G)singing when the (Dsus4)even(D)ing (G)come(Gsus4)s(G)",
          "(C2)Ten thousand (G)years and then (Dsus4)forever(D)mo(G)r(Gsus4)e(G)",
        ],
      },
      { id: "c1", kind: "lyric", section: "Chorus 1", lines: lines("Chorus", 4) },
      { id: "c2", kind: "lyric", section: "Chorus 1", lines: lines("More chorus", 4) },
      { id: "b1", kind: "lyric", section: "Bridge 1", lines: lines("Bridge", 4) },
      { id: "b2", kind: "lyric", section: "Bridge 1", lines: lines("More bridge", 4) },
    ],
    chords: { key: "G", display: "letters" },
  },
});
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, { title: "Look", entries: [{ item_id: song.id }] });
const live = await api("POST", `/sets/${set.id}/live`, ada.token);
const sheetPath = new URL(live.sheet_url).pathname;
const browser = await launch();

const contrast = (page, png) =>
  page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let lo = 255;
    let hi = 0;
    for (let i = 0; i < d.length; i += 4) {
      const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return hi - lo;
  }, png.toString("base64"));

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
]) {
  const size = `${viewport.width}x${viewport.height}`;
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 1000, hasTouch: viewport.width < 1000 });
  const page = await ctx.newPage();
  await page.goto(base + sheetPath, { waitUntil: "networkidle" });
  await untilBody(page, "Bridge line 1");
  await page.getByRole("button", { name: "Pin Bridge 1", exact: true }).click();
  await page.getByRole("button", { name: "Pin Chorus 1", exact: true }).click();
  const panel = page.getByRole("region", { name: "Pinned Bridge 1", exact: true });
  const label = await panel.getByText("Bridge 1", { exact: true }).boundingBox();
  const scroller = panel.locator("div.overflow-y-auto");
  const box = await scroller.boundingBox();
  const most = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight);
  let worst = { contrast: 0, at: 0 };
  for (let at = 0; at <= Math.min(most, 120); at += 3) {
    await scroller.evaluate((el, v) => (el.scrollTop = v), at);
    await page.waitForTimeout(30);
    const png = await page.screenshot({ clip: { x: box.x, y: box.y, width: Math.min(box.width, 300), height: 2 } });
    const c = await contrast(page, png);
    if (c > worst.contrast) worst = { contrast: Math.round(c), at };
  }
  check(
    most > 0 && box.y >= label.y + label.height && worst.contrast < 60,
    `${size}: text scrolled in a pinned panel never shows against its label (sharpest edge ${worst.contrast} at ${worst.at}px)`,
  );
  await scroller.evaluate((el) => (el.scrollTop = 44));
  await page.screenshot({ path: out + `pc1-pinned-scrolled-${size}.png` });
  await ctx.close();
}

const words = async (page) =>
  page.evaluate(() => {
    const rect = (node) => {
      const r = document.createRange();
      r.selectNodeContents(node);
      return r.getBoundingClientRect();
    };
    const found = [];
    for (const p of document.querySelectorAll("p")) {
      if (!/singing|forever/.test(p.textContent) || !p.querySelector(":scope > span")) continue;
      const cols = [...p.querySelectorAll(":scope > span > *")];
      const touching = [];
      const unjoined = [];
      let prev = null;
      for (const node of p.querySelector(":scope > span").childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          prev = null;
          continue;
        }
        const text = node.children[1];
        const words = [...text.childNodes].filter((n) => !(n.nodeType === 1 && n.hasAttribute("aria-hidden")));
        const own = words.length ? (() => {
          const r = document.createRange();
          r.setStartBefore(words[0]);
          r.setEndAfter(words.at(-1));
          return r.getBoundingClientRect();
        })() : null;
        if (prev && own && prev.own && prev.text.textContent.trim()) {
          const gap = own.left - prev.own.right;
          const joiner = prev.text.querySelector("[aria-hidden]")?.getBoundingClientRect();
          if (gap > 1 && !(joiner && joiner.width >= gap - 1)) unjoined.push(`${prev.text.textContent}|${text.textContent} ${gap.toFixed(1)}px`);
        }
        prev = { own, text };
      }
      const labels = cols.map((c) => c.firstElementChild).filter((c) => c && c.textContent.trim());
      for (let i = 1; i < labels.length; i++) {
        const a = rect(labels[i - 1]);
        const b = rect(labels[i]);
        if (Math.abs(a.top - b.top) < 2 && b.left - a.right < 2) touching.push(`${labels[i - 1].textContent}${labels[i].textContent}`);
      }
      found.push({ line: p.innerText.replace(/\s+/g, " "), touching, unjoined });
    }
    return found;
  });

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  const size = `${viewport.width}x${viewport.height}`;
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  await page.goto(base + sheetPath, { waitUntil: "networkidle" });
  await untilBody(page, "Bridge line 1");
  const found = await words(page);
  check(found.length === 2, `${size}: the Sheet page shows both chord lines (${found.length})`);
  check(
    found.every((f) => f.touching.length === 0),
    `${size}: no two chords on a line touch (${JSON.stringify(found.flatMap((f) => f.touching))})`,
  );
  check(
    found.every((f) => f.unjoined.length === 0),
    `${size}: a word stretched by its chord is joined across the gap (${JSON.stringify(found.flatMap((f) => f.unjoined))})`,
  );
  await page.getByText("Verse 1", { exact: true }).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: out + `pc2-chords-${size}.png` });
  await ctx.close();
}

await api("POST", `/live/${live.id}/end`, ada.token);
await browser.close();
