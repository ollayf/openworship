import { base, api, person, launch, signedInPage, check, supabaseMode, loginLink } from "./lib.mjs";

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
  "Not saved without an account. Your work is gone when you close or reload this page, or sign in later. Sign in first to keep it.";
const LOSES =
  "What you made without an account will not be in your account. Signing in now loses it.";
const GONE =
  "Items made without an account are not saved, and are gone after a reload or in another tab.";
const noteIn = (scope) => scope.locator("p", { hasText: /^not saved without an account/i }).first();
const noteText = (scope) => noteIn(scope).textContent({ timeout: 10000 }).catch(() => "");
function measure(el) {
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgb = (c) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  };
  const lum = ([r, g, b]) =>
    [r, g, b]
      .map((v) => v / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  let host = el;
  while (host && rgb(getComputedStyle(host).backgroundColor)[3] === 0) host = host.parentElement;
  const fg = lum(rgb(getComputedStyle(el).color));
  const bg = lum(host ? rgb(getComputedStyle(host).backgroundColor) : [255, 255, 255]);
  const box = el.getBoundingClientRect();
  return {
    size: parseFloat(getComputedStyle(el).fontSize),
    ratio: Math.round(((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)) * 10) / 10,
    inView: box.top >= 0 && box.bottom <= innerHeight,
  };
}
async function readable(where, loc) {
  let m = null;
  for (let i = 0; i < 10 && !(m?.size > 0); i++) {
    if (i) await new Promise((r) => setTimeout(r, 300));
    m = await loc.evaluate(measure).catch(() => null);
  }
  check(
    !!m && m.size >= 12 && m.ratio >= 7 && m.inView,
    `visitor: ${where}'s note is 12px or more, 7:1 or more, in view at 1440 x 900 (${JSON.stringify(m)})`,
  );
}
const anon = await (await browser.newContext({ viewport: DESKTOP })).newPage();
await anon.goto(base + "/", { waitUntil: "networkidle" });
check(await anon.getByText(LANDING).first().isVisible(), "visitor: the landing shows first");
check((await noteText(anon.locator("main"))) === NOTE, "visitor: the landing says the work is not saved, before anything is made");
await readable("the landing", noteIn(anon.locator("main")));
const newItem = anon.getByRole("button", { name: "New Item" }).first();
check(
  await noteIn(anon.locator("main"))
    .evaluate((p, b) => p.getBoundingClientRect().top >= b.getBoundingClientRect().bottom, await newItem.elementHandle(), { timeout: 5000 })
    .catch(() => false),
  "visitor: the landing's note sits under New Item",
);
check((await anon.locator('a[href="/donate"]').count()) === 0, "visitor: the landing has no Donate link");
await newItem.click();
await anon.getByRole("menuitem", { name: "New Song" }).click();
await anon.waitForURL(/\/set\//, { timeout: 10000 }).catch(() => {});
const songUrl = anon.url();
check((await noteText(anon)) === NOTE, "visitor: the Item editor says the work is not saved");
await readable("the Item editor", noteIn(anon));
await anon.getByRole("link", { name: "Back", exact: true }).first().waitFor({ timeout: 10000 });
const editorHeader = (await anon.locator("header").first().innerText()).replace(/\s+/g, " ");
check(!/\bsaved\b/i.test(editorHeader), `visitor: the editor's header shows nothing like Saved (${editorHeader})`);
await anon.locator("textarea").first().fill("Visitor line one");
await anon.getByRole("link", { name: "Back", exact: true }).first().click();
await anon.waitForURL(base + "/", { timeout: 10000 }).catch(() => {});
const note = anon.locator("header p", { hasText: /not saved without an account/i }).first();
check((await note.textContent().catch(() => "")) === NOTE, "visitor: the note by Sign in says the work is not saved");
await readable("the home", note);
check((await anon.locator('a[href="/donate"]').count()) === 0, "visitor: the home and its footer have no Donate link");
await anon.getByRole("button", { name: "New", exact: true }).first().click();
await anon.getByText("Drag an item in to add it to this set", { exact: false }).first().waitFor({ timeout: 10000 }).catch(() => {});
await anon.getByRole("link", { name: "Present", exact: false }).first().click();
await anon.waitForURL(/\/present/, { timeout: 10000 }).catch(() => {});
check((await noteText(anon.locator("aside"))) === NOTE, "visitor: Present's sidebar says the work is not saved");
await readable("Present's sidebar", noteIn(anon.locator("aside")));
await anon.getByRole("link", { name: "Home" }).first().click();
await anon.waitForURL(base + "/", { timeout: 10000 }).catch(() => {});
const sets = () => anon.locator("main section").first().getByRole("button", { name: "Edit" }).count();
const setsBefore = await sets();
await anon.getByRole("button", { name: "New", exact: true }).nth(1).click();
await anon.getByRole("menuitem", { name: "New Scripture" }).click();
await anon.waitForURL(/\/set\//, { timeout: 10000 }).catch(() => {});
const scriptureCalls = [];
anon.on("request", (r) => {
  if (/\/api\/scripture\/(bolls|youversion)\//.test(r.url())) scriptureCalls.push(r.url());
});
const importBtn = anon.getByRole("button", { name: "Import", exact: true }).first();
await importBtn.waitFor({ timeout: 10000 }).catch(() => {});
check(
  (await anon.getByText("Importing scripture requires an account.", { exact: true }).count()) > 0,
  "visitor: the scripture importer says Importing scripture requires an account, before anything is pressed",
);
await readable("the scripture importer", anon.getByText("Importing scripture requires an account.", { exact: true }).first());
check(
  (await anon.getByText("Add a manual verse, an image or a point to build a message.", { exact: true }).count()) > 0 &&
    !(await anon.getByText(/import a passage above/i).count()),
  "visitor: under the locked importer the editor offers only what a visitor can do",
);
const refInput = anon.locator('input[placeholder^="e.g. John 3"]').first();
await refInput.fill("John 3:16-17");
check(await importBtn.isDisabled(), "visitor: scripture Import cannot be pressed");
await refInput.press("Enter");
await anon.waitForTimeout(1500);
check(scriptureCalls.length === 0, `visitor: typing a passage and Enter send nothing to be refused (${scriptureCalls.join(", ")})`);
check(!(await anon.getByText("Item not found.").count()), "visitor: the scripture Item is still open after trying to import");
await anon.getByRole("link", { name: "Back", exact: true }).first().click();
await anon.waitForURL(base + "/", { timeout: 10000 }).catch(() => {});
check(
  (await anon.getByText("New Song").count()) > 0 && (await sets()) === setsBefore && setsBefore > 0,
  "visitor: after trying a scripture Import the library is intact",
);
await anon.getByRole("link", { name: "Sign in", exact: true }).first().click();
await anon.waitForURL(/\/login/, { timeout: 10000 }).catch(() => {});
const loses = anon.locator("p", { hasText: LOSES }).first();
check((await loses.textContent({ timeout: 10000 }).catch(() => "")) === LOSES, "visitor with work: the login page says signing in now loses it");
const firstSignIn = anon.getByRole("button").first();
check(
  await loses
    .evaluate((p, b) => p.getBoundingClientRect().bottom <= b.getBoundingClientRect().top, await firstSignIn.elementHandle())
    .catch(() => false),
  "visitor with work: the warning sits above the sign-in buttons",
);
await readable("the login page", loses);
await anon.goBack();
await anon.waitForURL(base + "/", { timeout: 10000 }).catch(() => {});
check((await anon.getByText("New Song").count()) > 0, "visitor: going back from the login page keeps the work");
await anon.goto(songUrl, { waitUntil: "networkidle" });
check(
  (await anon.getByText("Item not found.", { exact: true }).count()) > 0 &&
    (await anon.getByText(GONE, { exact: true }).count()) > 0,
  "visitor: the Item's address after a reload says Item not found and why",
);
await anon.goto(base + "/about", { waitUntil: "networkidle" });
check(
  (await anon.locator('a[href="/donate"]').count()) === 0 && !(await anon.getByText(/donate/i).count()),
  "visitor: About has no Donate link or ask",
);
await anon.goto(base + "/", { waitUntil: "networkidle" });
check(
  await anon.getByText(LANDING).first().isVisible(),
  "visitor: after a reload the Item is gone, as the note says",
);
await anon.goto(base + "/login", { waitUntil: "networkidle" });
check(!(await anon.getByText(LOSES).count()), "visitor with nothing made: the login page shows no warning");
if (supabaseMode) {
  const bea = await person(`bea-visitor-${Date.now()}@example.test`, "Bea Visitor");
  const before = await (await browser.newContext({ viewport: DESKTOP })).newPage();
  await before.goto(base + "/", { waitUntil: "networkidle" });
  await before.getByRole("button", { name: "New Item" }).first().click();
  await before.getByRole("menuitem", { name: "New Song" }).click();
  await before.waitForURL(/\/set\//, { timeout: 10000 }).catch(() => {});
  await before.locator("textarea").first().fill("Made before signing in");
  await before.getByRole("link", { name: "Back", exact: true }).first().click();
  await before.waitForURL(base + "/", { timeout: 10000 }).catch(() => {});
  await before.goto(await loginLink(bea.email), { waitUntil: "networkidle" });
  await before.waitForTimeout(3000);
  const beaItems = await api("GET", `/workspaces/${bea.ws}/items`, bea.token);
  check(
    !beaItems.some((i) => i.title === "New Song") &&
      !(await before.getByText("Made before signing in").count()),
    "visitor: work made before signing in is not in the account afterwards, as the note says",
  );
}
const KEEPS = "Your Items and Sets stay in your account.";
for (const [name, viewport, path] of [
  ["desktop", DESKTOP, "/"],
  ["phone", PHONE, "/?tab=settings"],
]) {
  const { ctx, page } = await signedInPage(browser, ada, viewport);
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign out", exact: true }).first().click();
  const said = ((await page.getByRole("alertdialog").textContent({ timeout: 10000 }).catch(() => "")) ?? "").replace(/\s+/g, " ");
  check(said.includes(`until you end them. ${KEEPS}`), `${name}, signed in: the sign-out dialog says the Items and Sets stay in the account`);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await ctx.close();
}
const phoneVisitor = await (await browser.newContext({ viewport: PHONE })).newPage();
await phoneVisitor.goto(base + "/", { waitUntil: "networkidle" });
check(
  (await phoneVisitor.getByRole("link", { name: "Sign In", exact: true }).count()) > 0 &&
    (await phoneVisitor.getByRole("button", { name: "New Item" }).count()) === 0,
  "visitor, phone: only Sign In is offered, so nothing can be made and lost",
);
check(
  !(await phoneVisitor.getByText(/saved only on this device/i).count()),
  "visitor, phone: nothing says the work is saved on this device",
);
await phoneVisitor.goto(base + "/?tab=settings", { waitUntil: "networkidle" });
check(
  !(await phoneVisitor.getByText(/saved only on this device/i).count()),
  "visitor, phone: the Settings tab's device note does not show in a browser",
);
await browser.close();
