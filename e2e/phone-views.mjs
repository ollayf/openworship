import { base, out, api, person, ensureAccount, launch, signIn, signedInPage, check, untilBody, loginLink, supabaseMode } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const PHONE = { viewport: { width: 390, height: 844 }, userAgent: IPHONE, hasTouch: true, isMobile: true };

const stamp = Date.now();
const ada = await person(`ada-${stamp}@example.test`, "Ada");
const cyEmail = `cy-${stamp}@example.test`;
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
  title: `Views ${stamp}`,
  entries: [{ item_id: song.id }],
});
const liveNow = async () => {
  const summary = (await api("GET", `/sets/${set.id}`, ada.token)).live;
  return summary ? api("GET", `/live/${summary.id}`, ada.token) : null;
};
const path = (u) => new URL(u, base).pathname;
const slide = (page, n) => page.getByRole("button", { name: `Amazing Grace, slide ${n}`, exact: true });
const menu = (page) => page.getByRole("button", { name: "Menu", exact: true });
const entry = (page, name) => page.getByRole("button", { name, exact: true });
const pick = async (page, name) => {
  await menu(page).click();
  await entry(page, name).click();
};
const sheetPick = async (page, name) => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await entry(page, name).click();
};
const VIEWS = ["REMOTE", "SCREEN", "SHEET", "HOME"];
const listed = async (page) => {
  await entry(page, "Home").or(entry(page, "Sheet")).first().waitFor({ timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(500);
  const all = await page.locator("button:visible").allInnerTexts();
  return JSON.stringify(all.map((s) => s.trim().toUpperCase()).filter((t) => VIEWS.includes(t)));
};
const onScreen = (page) =>
  page
    .waitForFunction(
      () => document.body.style.overflow === "hidden" && /slide words/.test(document.body.innerText),
      null,
      { timeout: 15000 },
    )
    .catch(() => {});
const tapScreen = async (page) => {
  await onScreen(page);
  await page.waitForTimeout(500);
  await page.touchscreen.tap(195, 600);
  await menu(page).waitFor({ timeout: 2000 }).catch(() => {});
};
const noFullscreen = (page) => page.evaluate(() => document.fullscreenElement === null);
const asked = async (page) => (await page.getByRole("button", { name: "Take control", exact: true }).count()) > 0;

const browser = await launch();
const { page: laptop } = await signedInPage(browser, ada);
await laptop.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
const live = await untilText(liveNow, (l) => !!l && l.held.includes("computer"));
check(!!live, "the computer presents the Set");
const projection = path(live.projection_url);
const sheet = path(live.sheet_url);

async function phone(who) {
  const ctx = await browser.newContext(PHONE);
  if (who) await signIn(ctx, who);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e).slice(0, 300)));
  return { ctx, page };
}

async function pressPresent(page) {
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await untilBody(page, `Views ${stamp}`);
  await page.getByRole("button", { name: "Present", exact: true }).first().click();
  await slide(page, 3).waitFor({ timeout: 20000 }).catch(() => {});
}

const A = await phone(ada);
await pressPresent(A.page);
check((await slide(A.page, 3).count()) === 1, "phone A presses Present on the Set and gets the Remote");
check(
  (await A.page.getByRole("link", { name: "Back", exact: true }).count()) === 0 && (await menu(A.page).count()) === 1,
  "the Remote has the menu button where the Back arrow was",
);
check((await entry(A.page, "End session").count()) === 1, "End session stays on the Remote");
await menu(A.page).click();
check(
  (await listed(A.page)) === JSON.stringify(["SCREEN", "SHEET", "HOME"]),
  "the Remote's menu lists Screen, Sheet and Home",
);
await A.page.screenshot({ path: out + "v1-remote-menu.png" });
check((await liveNow()).held.includes("phone"), "phone A holds the phone's place");

await entry(A.page, "Screen").click();
await A.page.waitForURL((u) => u.pathname === projection, { timeout: 15000 }).catch(() => {});
check(path(A.page.url()) === projection, "Screen opens this session's Projection page");
const freed = await liveNow();
check(!freed.held.includes("phone") && freed.ended_at === null, "leaving the Remote frees the phone's place at once and the Live session runs on");
await untilBody(A.page, "First slide words");
check(
  (await A.page.getByRole("alertdialog").count()) === 0 && !(await A.page.locator("body").innerText()).includes("Connect a screen"),
  "the Projection page opens straight on the Slide, with no box",
);
check(await noFullscreen(A.page), "the Projection page is not made full screen");

const B = await phone(ada);
await pressPresent(B.page);
check(!(await asked(B.page)) && (await slide(B.page, 3).count()) === 1, "right after, a second phone presses Present and controls without being asked");
await slide(B.page, 3).click();
const moved = await untilText(liveNow, (l) => l?.state?.slideId === "s3");
check(moved?.state?.slideId === "s3", "the second phone's tap moves the Live session");
await untilBody(A.page, "Third slide words");
check((await A.page.locator("body").innerText()).includes("Third slide words"), "phone A, now a Screen, follows the second phone");

await A.page.waitForTimeout(3500);
check((await menu(A.page).count()) === 0, "the Screen view shows no menu button before a tap");
await A.page.screenshot({ path: out + "v2-screen-untouched.png" });
await A.page.touchscreen.tap(195, 600);
await menu(A.page).waitFor({ timeout: 2000 }).catch(() => {});
check((await menu(A.page).count()) === 1, "a tap shows the menu button");
await A.page.screenshot({ path: out + "v3-screen-tapped.png" });
await A.page.waitForTimeout(3300);
check((await menu(A.page).count()) === 0, "the menu button is gone 3 seconds later");
check(await noFullscreen(A.page), "tapping the Projection page does not make it full screen");

await tapScreen(A.page);
await menu(A.page).click();
check(
  (await listed(A.page)) === JSON.stringify(["REMOTE", "SHEET", "HOME"]),
  "signed in, the Screen view's menu lists Remote, Sheet and Home",
);
await entry(A.page, "Sheet").click();
await A.page.waitForURL((u) => u.pathname === sheet, { timeout: 15000 }).catch(() => {});
await untilBody(A.page, "Third slide words");
check(path(A.page.url()) === sheet, "Sheet opens this session's Sheet page");
await A.page.screenshot({ path: out + "v4-sheet.png" });
await A.page.goBack({ waitUntil: "networkidle" }).catch(() => {});
check(![projection, sheet].includes(path(A.page.url())), "Back does not walk through the views");
await A.page.goto(base + sheet, { waitUntil: "networkidle" });

await sheetPick(A.page, "Remote");
await A.page.getByRole("button", { name: "Take control", exact: true }).waitFor({ timeout: 20000 }).catch(() => {});
check(await asked(A.page), "going back to the Remote while the second phone controls asks Take control / Just watch");
await entry(A.page, "Just watch").click();
await A.page.getByRole("alertdialog").waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
check((await menu(A.page).count()) === 1 && (await entry(A.page, "Disconnect").count()) === 1, "just watching, the Remote keeps the menu and Disconnect");
await A.page.screenshot({ path: out + "v5-remote-watch.png" });

await pick(B.page, "Sheet");
await B.page.waitForURL((u) => u.pathname === sheet, { timeout: 15000 }).catch(() => {});
check(!(await liveNow()).held.includes("phone"), "the second phone leaving for the Sheet frees the place");
await pick(A.page, "Screen");
await A.page.waitForURL((u) => u.pathname === projection, { timeout: 15000 }).catch(() => {});
await tapScreen(A.page);
await pick(A.page, "Remote");
await slide(A.page, 2).waitFor({ timeout: 20000 }).catch(() => {});
check(!(await asked(A.page)) && (await slide(A.page, 2).count()) === 1, "coming back to a free Remote takes control without asking");
await slide(A.page, 2).click();
const back = await untilText(liveNow, (l) => l?.state?.slideId === "s2");
check(back?.state?.slideId === "s2", "phone A controls again");
await pick(A.page, "Home");
await A.page.waitForURL((u) => u.pathname === "/", { timeout: 15000 }).catch(() => {});
check(path(A.page.url()) === "/" && (await liveNow()).held.includes("phone"), "Home keeps the Remote running");
await A.page.getByRole("link", { name: "Present", exact: true }).click();
await pick(A.page, "Sheet");
await A.page.waitForURL((u) => u.pathname === sheet, { timeout: 15000 }).catch(() => {});
check(!(await liveNow()).held.includes("phone"), "from Home, back on the Remote and off to the Sheet frees the place again");
await B.ctx.close();

const C = await phone(null);
await C.page.goto(base + sheet, { waitUntil: "networkidle" });
await untilBody(C.page, "Second slide words");
await C.page.getByRole("button", { name: "Settings", exact: true }).click();
check(
  (await entry(C.page, "Remote").count()) === 1 && (await entry(C.page, "Screen").count()) === 1,
  "a signed-out visitor's Sheet menu lists Remote and Screen",
);
await C.page.screenshot({ path: out + "v6-sheet-menu-signed-out.png" });
await entry(C.page, "Screen").click();
await C.page.waitForURL((u) => u.pathname === projection, { timeout: 15000 }).catch(() => {});
await untilBody(C.page, "Second slide words");
check(path(C.page.url()) === projection, "the visitor switches from the Sheet to the Screen");
await tapScreen(C.page);
await menu(C.page).click();
check(
  (await listed(C.page)) === JSON.stringify(["REMOTE", "SHEET"]),
  "signed out, the Screen view's menu lists Remote and Sheet, no Home",
);
await entry(C.page, "Sheet").click();
await C.page.waitForURL((u) => u.pathname === sheet, { timeout: 15000 }).catch(() => {});
check(path(C.page.url()) === sheet, "and back to the Sheet");
await C.page.getByRole("button", { name: "Settings", exact: true }).click();
await entry(C.page, "Remote").click();
await C.page.waitForURL(/\/login\?/, { timeout: 15000 }).catch(() => {});
const next = new URL(C.page.url()).searchParams.get("next");
check(next === path(live.join_url), "Remote takes a signed-out visitor to sign in, coming back to the QR code's address");
if (supabaseMode) {
  await C.page.goto(await loginLink(ada.email, next), { waitUntil: "networkidle" });
} else {
  await C.page.getByPlaceholder("email address").fill(ada.email);
  await C.page.getByRole("button", { name: "sign in", exact: true }).click();
}
await slide(C.page, 3).waitFor({ timeout: 20000 }).catch(() => {});
check(
  new URL(C.page.url()).searchParams.get("tab") === "present" && (await slide(C.page, 3).count()) === 1 && !(await asked(C.page)),
  "after signing in the visitor lands in the Remote for that Set",
);
await C.page.screenshot({ path: out + "v7-signed-in-remote.png" });
await C.ctx.close();

if (supabaseMode) await ensureAccount(cyEmail, "Cy");
const cy = await person(cyEmail, "Cy");
const D = await phone(cy);
await D.page.goto(base + sheet, { waitUntil: "networkidle" });
await untilBody(D.page, "Third slide words");
await D.page.getByRole("button", { name: "Settings", exact: true }).click();
await entry(D.page, "Screen").waitFor({ timeout: 10000 }).catch(() => {});
await D.page.waitForTimeout(1500);
check(
  (await entry(D.page, "Screen").count()) === 1 && (await entry(D.page, "Remote").count()) === 0,
  "a signed-in non-Member's Sheet menu has Screen and no Remote",
);
await entry(D.page, "Screen").click();
await D.page.waitForURL((u) => u.pathname === projection, { timeout: 15000 }).catch(() => {});
await tapScreen(D.page);
await menu(D.page).click();
await D.page.waitForTimeout(1500);
check(
  (await entry(D.page, "Sheet").count()) === 1 && (await entry(D.page, "Remote").count()) === 0,
  "and the Screen view's menu has no Remote",
);
await D.ctx.close();

const sideways = await browser.newContext({ ...PHONE, viewport: { width: 844, height: 390 } });
const F = await sideways.newPage();
await F.goto(base + sheet, { waitUntil: "networkidle" });
await untilBody(F, "Third slide words");
await F.getByRole("button", { name: "Settings", exact: true }).click();
const panel = entry(F, "QR Code").locator("xpath=..");
await panel.evaluate((el) => (el.scrollTop = el.scrollHeight));
const panelBox = await panel.boundingBox();
const lastBox = await F.getByRole("link", { name: "Sign in", exact: true }).boundingBox();
check(
  (await entry(F, "Screen").count()) === 1 &&
    (await F.evaluate(() => window.scrollY)) === 0 &&
    panelBox.y + panelBox.height <= 390 &&
    lastBox.y + lastBox.height <= 390,
  "a phone held sideways keeps the Sheet menu on the screen and reaches its last entry",
);
await F.screenshot({ path: out + "v9-sideways-sheet-menu.png" });
await sideways.close();

const computer = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const E = await computer.newPage();
await E.goto(base + projection, { waitUntil: "networkidle" });
await untilBody(E, "Third slide words");
await E.mouse.click(720, 450);
await E.keyboard.press("Enter");
await E.waitForTimeout(1000);
check((await E.getByRole("alertdialog").count()) === 0 && (await E.getByRole("button").count()) === 0, "a computer on the Projection link sees the Slide alone, no box and no menu");
check(await noFullscreen(E), "a computer's Projection page is not made full screen");
await E.screenshot({ path: out + "v8-computer-projection.png" });
await E.goto(base + sheet, { waitUntil: "networkidle" });
await E.getByRole("button", { name: "Settings", exact: true }).click();
check(
  (await entry(E, "Screen").count()) === 0 && (await entry(E, "Remote").count()) === 0 && (await entry(E, "QR Code").count()) === 1,
  "a computer on the Sheet link has no switch",
);
await computer.close();

const ending = await liveNow();
if (ending) await api("POST", `/live/${ending.id}/end`, ada.token);
await A.ctx.close();
console.log("ERRORS", JSON.stringify([...laptop.errors, ...A.page.errors]));
await browser.close();
