import { base, out, api, person, launch, check } from "./lib.mjs";

const ada = await person(`ada-sideways-${Date.now()}@example.test`, "Ada Sideways");
const long = "Bless the Lord O my soul O my soul worship His holy name sing like never before";
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "A very long song title that goes on and on past the edge of a phone",
  content: {
    slides: ["Verse 1", "Verse 1", "Chorus", "Chorus", "Bridge"].map((section, i) => ({
      id: `s${i}`,
      kind: "lyric",
      section,
      lines: [long, "Unbreakable-line-of-words-without-any-spaces-at-all"],
    })),
  },
});
const other = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "Amazing Grace",
  content: { slides: [{ id: "a", kind: "lyric", lines: ["Amazing grace"] }] },
});
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, {
  title: "A Sunday morning service with a long set name for the header",
  entries: [{ item_id: song.id }, { item_id: other.id }],
});
await api("POST", `/sets/${set.id}/live`, ada.token);
const live = (await api("GET", `/workspaces/${ada.ws}/sets`, ada.token)).find((s) => s.id === set.id).live;

const sideways = (page) =>
  page.evaluate(() => {
    const found = [];
    if (document.documentElement.scrollWidth > window.innerWidth) found.push(`page ${document.documentElement.scrollWidth}`);
    for (const el of document.querySelectorAll("*")) {
      const ox = getComputedStyle(el).overflowX;
      if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 1 && !el.classList.contains("overflow-x-auto"))
        found.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} ${el.scrollWidth}>${el.clientWidth}`);
    }
    return found;
  });
const swipe = async (page) => {
  await page.mouse.move(page.viewportSize().width / 2, 300);
  await page.mouse.wheel(300, 0);
  await page.waitForTimeout(300);
  return page.evaluate(() =>
    [window.scrollX ? "page" : "", ...[...document.querySelectorAll("*")].filter((e) => e.scrollLeft > 0 && !e.classList.contains("overflow-x-auto")).map((e) => e.tagName.toLowerCase())].filter(Boolean),
  );
};
const turn = (page, ms) =>
  page.evaluate((ms) => {
    for (const a of document.getAnimations()) if (a.animationName === "spin") (a.pause(), (a.currentTime = ms));
  }, ms);

const browser = await launch();
const screen = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
for (const width of [360, 390, 430]) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript((t) => {
    localStorage.setItem("ow-local-session", t);
    localStorage.setItem("ow-device-v1", "sideways-phone-1");
  }, ada.token);
  const page = await ctx.newPage();
  const state = async (name) => {
    await page.waitForTimeout(500);
    const wide = await sideways(page);
    const moved = await swipe(page);
    check(wide.length === 0 && moved.length === 0, `${width}px, ${name}: nothing scrolls sideways (${[...wide, ...moved].join(", ")})`);
  };
  await page.goto(base + "/?tab=present", { waitUntil: "networkidle" });
  await page.getByText("Remote", { exact: true }).first().waitFor({ timeout: 15000 });
  for (const ms of [0, 5000, 15000, 25000, 35000]) {
    await turn(page, ms);
    await state(`the Remote button with its words turned ${Math.round((ms / 40000) * 360)}°`);
  }
  if (width === 390) await page.screenshot({ path: out + "sideways-remote-entry.png" });
  await page.getByText("Remote", { exact: true }).first().click();
  await page.getByText(live.screen_code, { exact: false }).first().waitFor({ timeout: 15000 }).catch(() => {});
  await state("the Screen link with its QR and long address");
  await screen.goto(live.screen_url, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Disconnect", exact: true }).waitFor({ timeout: 15000 }).catch(() => {});
  await state("connected, with the slides and Controls");
  await page.getByRole("button", { name: "Amazing Grace", exact: true }).first().click().catch(() => {});
  await state("another song's tab");
  await page.getByRole("button", { name: "Settings", exact: true }).last().click().catch(() => {});
  await state("Settings");
  await page.getByRole("button", { name: "Disconnect", exact: true }).click();
  await state("the Disconnect question");
  if (width === 390) await page.screenshot({ path: out + "sideways-disconnect.png" });
  await ctx.close();
}
await browser.close();
