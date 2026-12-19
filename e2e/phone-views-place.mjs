import { base, out, api, person, launch, signIn, signedInPage, check, untilBody } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD =
  "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const PHONE = { viewport: { width: 390, height: 844 }, userAgent: IPHONE, hasTouch: true, isMobile: true };
const SIDEWAYS = { ...PHONE, viewport: { width: 844, height: 390 } };
const TABLET = { viewport: { width: 820, height: 1180 }, userAgent: IPAD, hasTouch: true, isMobile: true };

const stamp = Date.now();
const ada = await person(`ada-place-${stamp}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "Amazing Grace",
  content: {
    slides: [
      { id: "s1", kind: "lyric", section: "Verse 1", lines: ["First slide words"] },
      { id: "s2", kind: "lyric", section: "Verse 2", lines: ["Second slide words"] },
      { id: "s3", kind: "lyric", section: "Chorus", lines: ["Third slide words"] },
    ],
  },
});
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, {
  title: `Place ${stamp}`,
  entries: [{ item_id: song.id }],
});
const liveNow = async () => {
  const summary = (await api("GET", `/sets/${set.id}`, ada.token)).live;
  return summary ? api("GET", `/live/${summary.id}`, ada.token) : null;
};
const path = (u) => new URL(u, base).pathname;
const phoneSlide = (page, n) => page.getByRole("button", { name: `Amazing Grace, slide ${n}`, exact: true });
const menu = (page) => page.getByRole("button", { name: "Menu", exact: true });
const entry = (page, name) => page.getByRole("button", { name, exact: true });
const asked = async (page) => (await entry(page, "Take control").count()) > 0;
const text = (page) => page.locator("body").innerText().catch(() => "");
const pick = async (page, name) => {
  await menu(page).click();
  await entry(page, name).click();
};
const tapScreen = async (page, x, y) => {
  await page
    .waitForFunction(() => /slide words/.test(document.body.innerText), null, { timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(500);
  await page.touchscreen.tap(x, y);
  await menu(page).waitFor({ timeout: 2000 }).catch(() => {});
};
const slideIs = (id) => untilText(liveNow, (l) => l?.state?.slideId === id);
const phoneFree = async () => !(await liveNow()).held.includes("phone");

const browser = await launch();
async function device(options, who) {
  const ctx = await browser.newContext(options);
  if (who) await signIn(ctx, who);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e).slice(0, 300)));
  return { ctx, page };
}
async function pressPresent(page) {
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await untilBody(page, `Place ${stamp}`);
  await page.getByRole("button", { name: "Present", exact: true }).first().click();
  await Promise.race([
    phoneSlide(page, 3).waitFor({ timeout: 20000 }),
    entry(page, "Take control").waitFor({ timeout: 20000 }),
  ]).catch(() => {});
}

const { page: laptop } = await signedInPage(browser, ada);
await laptop.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
const live = await untilText(liveNow, (l) => !!l && l.held.includes("computer"));
check(!!live, "the computer presents the Set");
const projection = path(live.projection_url);
const sheet = path(live.sheet_url);

const S = await device(SIDEWAYS, ada);
await S.page.goto(base + projection, { waitUntil: "networkidle" });
await tapScreen(S.page, 420, 200);
await pick(S.page, "Remote");
await S.page.waitForURL((u) => u.pathname === "/present", { timeout: 20000 }).catch(() => {});
const both = await untilText(liveNow, (l) => l?.held.includes("phone"));
await S.page.waitForTimeout(1500);
check(
  !(await asked(S.page)) && !(await text(S.page)).includes("another computer"),
  "a phone held sideways presses Remote from the Screen menu while a computer presents: no question",
);
check(
  both?.held.includes("computer") && both?.held.includes("phone"),
  "the sideways phone takes the phone's place and the computer keeps its own",
);
check(
  !(await asked(laptop)) && !(await text(laptop)).includes("took control"),
  "the computer keeps controlling without being asked anything",
);
await S.page.screenshot({ path: out + "p1-sideways-present.png" });
await S.page.getByText("Third slide words").first().click();
check((await slideIs("s3"))?.state?.slideId === "s3", "the sideways phone changes the Slide");
await laptop.getByText("First slide words").first().click();
check((await slideIs("s1"))?.state?.slideId === "s1", "and the computer changes it too, so it kept its place");
check(!(await asked(laptop)) && !(await text(laptop)).includes("took control"), "the computer still has not been asked anything");
await pick(S.page, "Screen");
await S.page.waitForURL((u) => u.pathname === projection, { timeout: 15000 }).catch(() => {});
check(path(S.page.url()) === projection && (await phoneFree()), "the sideways phone leaves for the Screen and frees the phone's place at once");
await S.ctx.close();

const T = await device(TABLET, ada);
await T.page.goto(base + projection, { waitUntil: "networkidle" });
await tapScreen(T.page, 410, 800);
await pick(T.page, "Remote");
await T.page.waitForURL((u) => u.pathname === "/present", { timeout: 20000 }).catch(() => {});
await untilText(liveNow, (l) => l?.held.includes("phone"));
check(
  (await menu(T.page).count()) === 1 && (await T.page.getByRole("link", { name: "Home", exact: true }).count()) === 0,
  "a tablet's Remote (Present) has the menu in place of Home",
);
await menu(T.page).click();
const tabletEntries = (await T.page.locator("button:visible").allInnerTexts())
  .map((s) => s.trim().toUpperCase())
  .filter((s) => ["REMOTE", "SCREEN", "SHEET", "HOME"].includes(s));
check(JSON.stringify(tabletEntries) === JSON.stringify(["SCREEN", "SHEET", "HOME"]), "the tablet's menu lists Screen, Sheet and Home");
await T.page.screenshot({ path: out + "p2-tablet-present-menu.png" });
await entry(T.page, "Screen").click();
await T.page.waitForURL((u) => u.pathname === projection, { timeout: 15000 }).catch(() => {});
check(path(T.page.url()) === projection && (await phoneFree()), "Remote → menu → Screen on the tablet frees the phone's place at once");

const B = await device(PHONE, ada);
await pressPresent(B.page);
check(!(await asked(B.page)) && (await phoneSlide(B.page, 3).count()) === 1, "right after, a phone presses Present and controls without being asked");
await phoneSlide(B.page, 2).click();
check((await slideIs("s2"))?.state?.slideId === "s2", "the phone's tap moves the Live session");

await tapScreen(T.page, 410, 800);
await pick(T.page, "Remote");
await entry(T.page, "Take control").waitFor({ timeout: 20000 }).catch(() => {});
check(await asked(T.page), "the tablet coming back is asked, because that phone took control");
await T.page.screenshot({ path: out + "p3-tablet-asked.png" });
await entry(T.page, "Just watch").click();

await B.page.getByRole("alertdialog").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
await B.page.getByRole("button", { name: "Settings", exact: true }).last().click();
await entry(B.page, "Disconnect").first().click();
await B.page.getByRole("alertdialog").waitFor({ timeout: 5000 }).catch(() => {});
await B.page.getByRole("alertdialog").getByRole("button", { name: "Disconnect", exact: true }).click();
await B.page.waitForTimeout(300);
check(await phoneFree(), "Disconnect on the phone's Remote frees the place at once");
check((await liveNow()).ended_at === null, "and the Live session keeps running");

await pick(T.page, "Sheet");
await T.page.waitForURL((u) => u.pathname === sheet, { timeout: 15000 }).catch(() => {});
await untilBody(T.page, "Second slide words");
await T.page.getByRole("button", { name: "Settings", exact: true }).click();
await entry(T.page, "Remote").click();
await T.page.waitForURL((u) => u.pathname === "/present", { timeout: 20000 }).catch(() => {});
await untilText(liveNow, (l) => l?.held.includes("phone"));
await T.page.waitForTimeout(1500);
check(!(await asked(T.page)) && (await liveNow()).held.includes("phone"), "the tablet coming back to a free place is not asked");
await pick(T.page, "Sheet");
await T.page.waitForURL((u) => u.pathname === sheet, { timeout: 15000 }).catch(() => {});
check(path(T.page.url()) === sheet && (await phoneFree()), "Remote → menu → Sheet on the tablet frees the phone's place at once");
await pressPresent(B.page);
check(!(await asked(B.page)) && (await phoneSlide(B.page, 3).count()) === 1, "right after, a phone presses Present and controls without being asked");
await phoneSlide(B.page, 3).click();
check((await slideIs("s3"))?.state?.slideId === "s3", "and moves the Live session");
await B.ctx.close();
await T.ctx.close();

const C = await device(PHONE, null);
await C.page.goto(base + projection, { waitUntil: "networkidle" });
await tapScreen(C.page, 195, 600);
await pick(C.page, "Remote");
await C.page.waitForURL(/\/login\?/, { timeout: 15000 }).catch(() => {});
check(path(C.page.url()) === "/login", "a signed-out visitor's Remote opens sign-in");
await C.page.goBack({ waitUntil: "networkidle" }).catch(() => {});
await untilBody(C.page, "Third slide words");
check(path(C.page.url()) === projection && (await text(C.page)).includes("Third slide words"), "Back from sign-in returns to the Screen view");
await C.ctx.close();

const ending = await liveNow();
if (ending) await api("POST", `/live/${ending.id}/end`, ada.token);
console.log("ERRORS", JSON.stringify([...laptop.errors, ...S.page.errors, ...T.page.errors, ...B.page.errors]));
await browser.close();
