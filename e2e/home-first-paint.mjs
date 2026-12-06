import { base, api, person, launch, signedInPage, check } from "./lib.mjs";

const LANDING = "Built for small home worship gatherings";
const SEO = /free worship presentation/;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const ada = await person(`ada-paint-${Date.now()}@example.test`, "Ada Paint");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "First Paint Song",
  content: { slides: [{ id: "a", kind: "lyric", section: "Verse 1", lines: ["One line"] }] },
});
await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, {
  title: "First Paint Set",
  entries: [{ item_id: song.id }],
});

function watch(landing) {
  const seen = { landing: false, titles: [], shell: false };
  window.__paint = seen;
  const look = () => {
    const title = document.title;
    if (seen.titles[seen.titles.length - 1] !== title) seen.titles.push(title);
    const text = document.body?.textContent ?? "";
    if (text.includes(landing)) seen.landing = true;
    if (text.includes("First Paint Song") || text.includes("First Paint Set")) seen.shell = true;
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
}

async function holdSignInCheck(ctx) {
  let release;
  const held = new Promise((r) => (release = r));
  await ctx.route(/\/api\/config(\?|$)/, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

const seen = (page) => page.evaluate(() => window.__paint);

const browser = await launch();
for (const [name, viewport] of [
  ["desktop", DESKTOP],
  ["phone", PHONE],
]) {
  const { ctx, page } = await signedInPage(browser, ada, viewport);
  await ctx.addInitScript(watch, LANDING);
  const release = await holdSignInCheck(ctx);
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  const during = await seen(page);
  check(!during.landing, `${name}, signed in: no landing while the sign-in check runs`);
  release();
  await page.getByText(/First Paint (Song|Set)/).first().waitFor({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);
  const after = await seen(page);
  check(after.shell, `${name}, signed in: the person's library shows`);
  check(!after.landing, `${name}, signed in: the landing never painted`);
  check(
    !after.titles.some((t) => SEO.test(t)),
    `${name}, signed in: the title never showed the signed-out title (${after.titles.join(" → ")})`,
  );
  check(
    after.titles.filter((t) => /\| /.test(t)).length === 1,
    `${name}, signed in: the title changed once, to the page shown`,
  );
  await ctx.close();

  const visitor = await browser.newContext({ viewport });
  await visitor.addInitScript(watch, LANDING);
  const releaseVisitor = await holdSignInCheck(visitor);
  const vpage = await visitor.newPage();
  await vpage.goto(base + "/", { waitUntil: "domcontentloaded" });
  const landed = await vpage
    .getByText(LANDING)
    .first()
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  check(landed, `${name}, visitor: the landing shows before the sign-in check ends`);
  check(SEO.test(await vpage.title()), `${name}, visitor: the title is the signed-out title at once`);
  releaseVisitor();
  await vpage.waitForLoadState("networkidle").catch(() => {});
  const v = await seen(vpage);
  check(
    v.titles.every((t) => !/\| /.test(t)),
    `${name}, visitor: the title never showed a signed-in page (${v.titles.join(" → ")})`,
  );
  check(await vpage.getByText(LANDING).first().isVisible(), `${name}, visitor: the landing stays`);
  await visitor.close();
}
const NOTE =
  "Without an account, what you make here is not saved, and is gone when this page reloads. Sign in first to keep your work.";
const anon = await (await browser.newContext({ viewport: DESKTOP })).newPage();
await anon.goto(base + "/", { waitUntil: "networkidle" });
await anon.getByRole("button", { name: /new item/i }).first().click();
await anon.locator("[role=menuitem]", { hasText: /new song/i }).first().click();
await anon.waitForURL(/\/set\//, { timeout: 10000 }).catch(() => {});
await anon.getByRole("link", { name: "Back", exact: true }).first().click();
await anon.waitForURL(base + "/", { timeout: 10000 }).catch(() => {});
const note = anon.locator("header p", { hasText: /without an account/i }).first();
check((await note.textContent().catch(() => "")) === NOTE, "visitor: the note by Sign in says the work is not saved");
await anon.reload({ waitUntil: "networkidle" });
check(
  await anon.getByText(LANDING).first().isVisible(),
  "visitor: after a reload the Item is gone, as the note says",
);
await browser.close();
