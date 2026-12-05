import { readFileSync } from "node:fs";
import { base, out, api, person, launch, signedInPage, btns, check, untilBody } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";
const ada = await person(`ada-${Date.now()}@example.test`, "Ada");
const browser = await launch();
const { ctx, page } = await signedInPage(browser, ada);
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /new item/i }).first().click();
await page.locator("[role=menuitem]", { hasText: /scripture/i }).first().click();

let existing = null;
const { youversion } = await (await fetch(`${base}/api/config`)).json();
const readable = youversion ? ((await (await fetch(`${base}/api/scripture/versions`)).json()).youversion ?? []) : [];
const NIV = 111;
const nivReadable = readable.includes(NIV);
const appSource = (path) => readFileSync(new URL(`../frontend/src/lib/${path}`, import.meta.url), "utf8");
const catalogue = JSON.parse(appSource("youversion-catalog.json")).bibles.map(([id, tag, abbr]) => ({ id, tag, abbr }));
const keyless = new Set([...appSource("bible.ts").matchAll(/\{ code: "([^"]+)"(?:, abbr: "([^"]+)")?/g)].flatMap((m) => [m[1], m[2]]));
const once = (abbr) => catalogue.filter((b) => b.abbr === abbr).length === 1;
const readableOther = readable
  .map((id) => catalogue.find((b) => b.id === id))
  .filter((b) => b && b.id !== NIV && once(b.abbr) && !keyless.has(b.abbr))
  .sort((a, b) => (b.tag === "en") - (a.tag === "en"))[0];
const text = async (p = page) => (await p.locator("body").innerText()).replace(/\s+/g, " ").toLowerCase();
const scripture = async () => (await api("GET", `/workspaces/${ada.ws}/items`, ada.token)).find((i) => i.kind === "scripture" && i.id !== existing?.id);
const saved = (want) => untilText(scripture, (item) => JSON.stringify(item?.content ?? {}).toLowerCase().includes(want.toLowerCase()));
const pick = async (p, abbr) => {
  await p.locator('div.pill[tabindex="0"]').first().click();
  await p.getByPlaceholder("Search versions").fill(abbr);
  await p.keyboard.press("Enter");
};

const ref = page.getByPlaceholder(/john 3/i).first();
const pill = page.locator('div.pill[tabindex="0"]').first();
const fallback = nivReadable ? "NIV" : "ESV";
const keyNote = !youversion ? "without a YouVersion key" : nivReadable ? "whose YouVersion key may read NIV" : "whose YouVersion key may not read NIV";
await page.waitForFunction((want) => document.querySelector('div.pill[tabindex="0"]')?.textContent?.trim() === want, fallback, { timeout: 15000 }).catch(() => {});
check((await pill.innerText()).trim() === fallback, `a new scripture Item starts in ${fallback} on a server ${keyNote}: ` + (await pill.innerText()).trim());
await ref.fill("John 3:16");
await page.getByRole("button", { name: /^import$/i }).click();
let scr = await saved("loved the world");
await page.screenshot({ path: out + "s6-scripture.png" });
check(JSON.stringify(scr?.content ?? {}).toLowerCase().includes("loved the world"), "the default version imports John 3:16 through the backend and saves it: " + JSON.stringify(scr?.content?.slides?.[0]?.lines ?? scr?.title));
check(scr?.title === `John 3:16 ${fallback}`, "the Item is named for the passage and its version: " + scr?.title);
const afterImport = await text();
check(!afterImport.includes("needs a youversion key") && !afterImport.includes("lookup failed") && !afterImport.includes("couldn't"), "the first Import shows no error");

await pill.click();
await page.waitForTimeout(500);
await page.screenshot({ path: out + "s6-version-picker.png" });
const offered = async () => (await page.locator("button[data-active] span:first-child").allInnerTexts()).map((t) => t.trim());
const listed = await offered();
check(listed.includes("ESV") && listed.includes("KJV"), "the version picker offers ESV and KJV: " + listed.length + " versions");
await page.getByPlaceholder("Search versions").fill("NIV");
await page.waitForTimeout(300);
const found = await offered();
if (nivReadable) check(found[0] === "NIV", `on a server ${keyNote} the picker offers NIV`);
else check(!listed.includes("NIV") && !found.includes("NIV"), `on a server ${keyNote} the picker does not offer NIV, in the list or in search: ` + JSON.stringify(found));
if (youversion) {
  check(!!readableOther, "the key may read a YouVersion version the app lists: " + JSON.stringify(readable.slice(0, 10)));
  if (readableOther) {
    await page.getByPlaceholder("Search versions").fill(readableOther.abbr);
    await page.waitForTimeout(300);
    const yv = await offered();
    check(yv.includes(readableOther.abbr), `the picker offers ${readableOther.abbr}, which the key may read: ` + JSON.stringify(yv));
  }
}
await page.getByPlaceholder("Search versions").fill("KJV");
await page.keyboard.press("Enter");
await page.waitForTimeout(300);
check((await pill.innerText()).trim() === "KJV", "typing KJV and pressing Enter picks KJV, not NKJV: " + (await pill.innerText()).trim());

await pick(page, "NKJV");
await ref.fill("John 3:17");
await page.getByRole("button", { name: /^import$/i }).click();
scr = await saved("John 3:17 NKJV");
const labels = (scr?.content?.slides ?? []).map((s) => s.reference);
check(labels.includes("John 3:17 NKJV") && !JSON.stringify(scr?.content ?? {}).includes("Gospel"), "an English version's reference uses the app's book name: " + JSON.stringify(labels));

if (!youversion) {
  existing = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
    kind: "scripture",
    title: "John 3:16 NIV",
    content: { slides: [{ id: "nivverse", kind: "scripture", reference: "John 3:16 NIV", section: "John 3:16 NIV", lines: ["For God so loved the world"], importIndex: 0 }] },
  });
  const other = await ctx.newPage();
  await other.goto(`${base}/set/${existing.id}`, { waitUntil: "networkidle" });
  const otherPill = other.locator('div.pill[tabindex="0"]').first();
  check((await otherPill.innerText()).trim() === "NIV", "an Item already in NIV still shows NIV: " + (await otherPill.innerText()).trim());
  const otherRef = other.getByPlaceholder(/john 3/i).first();
  const needsKey = "niv needs a youversion key, which this server doesn't have. pick another version.";
  await otherRef.fill("John 3:17");
  await other.getByRole("button", { name: /^import$/i }).click();
  await untilBody(other, needsKey);
  check((await text(other)).includes(needsKey), "importing in NIV without a server key says what to do");
  await otherRef.fill("John 3:18");
  await other.waitForTimeout(300);
  check(!(await text(other)).includes("needs a youversion key"), "the message clears when the reference changes");
  await other.getByRole("button", { name: /^import$/i }).click();
  await untilBody(other, needsKey);
  await pick(other, "ESV");
  await other.waitForTimeout(300);
  check((await otherPill.innerText()).trim() === "ESV" && !(await text(other)).includes("needs a youversion key"), "the message clears when another version is picked");
  await other.close();
}

await page.getByRole("button", { name: /add a point/i }).first().click();
await page.getByRole("menuitem", { name: /statement/i }).first().click();
await page.getByRole("menu").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
const pointBox = page.locator("[data-editor-scroll] textarea:visible, [data-editor-scroll] [contenteditable=true]:visible").last();
await pointBox.waitFor({ timeout: 15000 }).catch(() => {});
await pointBox.click();
await page.keyboard.type("Grace is a gift");
const asMessage = await untilText(
  () => api("GET", `/items/${scr?.id}`, ada.token),
  (x) => x.kind === "message" && JSON.stringify(x.content).includes("Grace is a gift"),
);
check(
  asMessage.kind === "message" && JSON.stringify(asMessage.content).includes("Grace is a gift"),
  "a point added on the screen saves the scripture item as a message: " + asMessage.kind,
);
await page.reload({ waitUntil: "networkidle" });
await untilBody(page, "grace is a gift");
await page.screenshot({ path: out + "s6-message-after-reload.png" });
const badge = page.locator("header").getByText("message", { exact: true });
check(
  (await badge.count()) > 0 && (await page.locator("body").innerText()).includes("Grace is a gift"),
  "after a reload it is still a message with its point",
);

await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /^new$/i }).last().click();
await page.locator("[role=menuitem]", { hasText: /media/i }).first().click();
await page.waitForTimeout(1500);

const fileInput = page.locator("input[type=file]").first();
await fileInput.setInputFiles(new URL("./photo.png", import.meta.url).pathname);
const items = await untilText(
  () => api("GET", `/workspaces/${ada.ws}/items`, ada.token),
  (list) => (list.find((i) => i.kind === "media")?.content?.slides?.[0]?.imageUrl ?? "").startsWith("/api/media/files/"),
);
await page.screenshot({ path: out + "s6-media.png" });
const media = items.find((i) => i.kind === "media");
const url = media?.content?.slides?.[0]?.imageUrl ?? "";
check(url.startsWith("/api/media/files/"), "image uploaded to storage, slide keeps only the URL: " + url.slice(0, 60));
const served = await fetch(new URL(url, base));
check(served.ok && (served.headers.get("content-type") ?? "").startsWith("image/"), "uploaded image is served");
const usage = await api("GET", `/workspaces/${ada.ws}/media/usage`, ada.token);
check(usage.used > 0, "workspace storage use counted: " + usage.used);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const late = (page, pattern, stale) => {
  let delivered;
  const done = new Promise((r) => (delivered = r));
  page.route(pattern, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = stale ? await route.fetch() : null;
    await pause(2000);
    await (response ? route.fulfill({ response }) : route.continue());
    setTimeout(delivered, 1000);
  });
  return done;
};
const ME = "**/api/me";
const CONFIG = "**/api/config";
const LISTS = /\/api\/workspaces\/[^/]+\/(items|sets)(\?.*)?$/;
const early = async (label, pattern, path, viewport, act) => {
  const who = await person(`early-${label}-${Date.now()}@example.test`, "Early");
  const opened = await signedInPage(browser, who, viewport);
  const loaded = late(opened.page, pattern, pattern === LISTS);
  await opened.page.goto(base + path, { waitUntil: "domcontentloaded" });
  await act(opened.page, who, loaded);
  await opened.ctx.close();
};
const desktop = { width: 1440, height: 900 };
const newItem = (opener, kind, what) => async (p, who, loaded) => {
  await p.getByRole("button", { name: opener }).first().click();
  await p.locator("[role=menuitem]", { hasText: new RegExp(kind, "i") }).first().click();
  await p.waitForURL(/\/set\//, { timeout: 15000 }).catch(() => {});
  const id = p.url().split("/set/")[1]?.split("?")[0];
  await loaded;
  const items = await untilText(
    () => api("GET", `/workspaces/${who.ws}/items`, who.token),
    (list) => list.some((i) => i.id === id),
    8000,
  );
  check(items.some((i) => i.id === id && i.kind === kind), `${what}: the Item is on the server`);
  check(!(await text(p)).includes("item not found"), `${what}: its page does not read "Item not found"`);
};
const newSet = (open, what) => async (p, who, loaded) => {
  await open(p);
  await loaded;
  const sets = await untilText(() => api("GET", `/workspaces/${who.ws}/sets`, who.token), (list) => list.length === 1, 8000);
  check(sets.length === 1, `${what}: the Set is on the server`);
  check(sets.length === 1 && (await text(p)).includes(sets[0].title.toLowerCase()), `${what}: it is still on the page`);
};
const homeNewSet = (p) => p.getByRole("button", { name: /new set/i }).first().click();
const presentNewSet = async (p) => {
  await p.getByRole("button", { name: /^new$/i }).first().click();
  await p.locator("[role=menuitem]", { hasText: /new set/i }).first().click();
};

await early("me", ME, "/", desktop, newItem(/new item/i, "scripture", "New Scripture clicked while the Workspaces load"));
await early("config", CONFIG, "/", desktop, newItem(/new item/i, "scripture", "New Scripture clicked before the sign-in check ends"));
await early("lists", LISTS, "/", desktop, newItem(/new item/i, "scripture", "New Scripture clicked while the library list is on its way"));
await early("song", ME, "/", desktop, newItem(/new item/i, "song", "New Song clicked while the Workspaces load"));
await early("media", ME, "/", desktop, newItem(/new item/i, "media", "New Media clicked while the Workspaces load"));
await early("set", ME, "/", desktop, newSet(homeNewSet, "New Set clicked while the Workspaces load"));
await early("set-lists", LISTS, "/", desktop, newSet(homeNewSet, "New Set clicked while the library list is on its way"));
await early("present", ME, "/present", desktop, newItem(/^new$/i, "song", "Present's New Song clicked while the Workspaces load"));
await early("present-set", ME, "/present", desktop, newSet(presentNewSet, "Present's New Set clicked while the Workspaces load"));
await early("phone", ME, "/?tab=catalogue", { width: 390, height: 844 }, async (p, who, loaded) => {
  await pause(1000);
  const before = await p.locator("button:visible").count();
  await loaded;
  check(before === 0, "the phone layout offers nothing to tap until the library has loaded: " + before);
});

console.log("ERRORS", JSON.stringify(page.errors));
await browser.close();
