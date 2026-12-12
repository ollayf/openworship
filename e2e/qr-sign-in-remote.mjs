import { base, out, api, person, ensureAccount, launch, signedInPage, check, untilBody, loginLink, supabaseMode } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";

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
  title: `Sunday ${stamp}`,
  entries: [{ item_id: song.id }],
});
const liveNow = async () => {
  const summary = (await api("GET", `/sets/${set.id}`, ada.token)).live;
  return summary ? api("GET", `/live/${summary.id}`, ada.token) : null;
};

const browser = await launch();
const { page: laptop } = await signedInPage(browser, ada);
await laptop.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
const qr = laptop.getByRole("img", { name: "QR code to control from your phone", exact: true });
await qr.waitFor({ timeout: 20000 });
const joinPath = new URL(await qr.getAttribute("data-join-url")).pathname;

async function scanAndSignIn(email, label) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const passed = [];
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) passed.push(new URL(f.url()).pathname);
  });
  await page.goto(base + joinPath, { waitUntil: "networkidle" });
  const link = page.getByRole("link", { name: "Sign in to control", exact: true });
  await link.waitFor({ timeout: 20000 });
  const next = new URL(await link.getAttribute("href"), base).searchParams.get("next");
  check(next === joinPath, `${label}: Sign in to control carries the QR's address as the return address`);
  if (supabaseMode) {
    await page.goto(await loginLink(email, next), { waitUntil: "networkidle" });
  } else {
    await link.click();
    await page.waitForURL(/\/login\?/);
    await page.getByPlaceholder("email address").fill(email);
    await page.getByRole("button", { name: "sign in", exact: true }).click();
  }
  return { ctx, page, passed };
}

const ada1 = await scanAndSignIn(ada.email, "may control");
const slide3 = ada1.page.getByRole("button", { name: "Amazing Grace, slide 3", exact: true });
await slide3.waitFor({ timeout: 20000 }).catch(() => {});
const at = new URL(ada1.page.url());
check(
  at.pathname === "/" && at.searchParams.get("tab") === "present" && (await slide3.count()) === 1,
  `a signed-out phone that scans the QR and signs in lands in the remote for that Set (${at.pathname}${at.search}, via ${ada1.passed.join(" → ")})`,
);
check(
  !ada1.passed.includes("/") || ada1.passed.indexOf("/") > ada1.passed.lastIndexOf(joinPath),
  "the phone does not stop at the front page on the way",
);
check(
  (await ada1.page.getByRole("button", { name: /Remote/ }).count()) === 0 &&
    (await ada1.page.getByRole("button", { name: "End session", exact: true }).count()) === 1,
  "the remote is connected without a tap on the Set or on Remote",
);
await ada1.page.screenshot({ path: out + "q1-qr-sign-in-remote.png" });
await slide3.click();
const moved = await untilText(liveNow, (l) => l?.state?.slideId === "s3");
check(moved?.state?.slideId === "s3", "the phone's first tap after signing in moves the Live session");
await untilBody(laptop, "Amazing Grace · 3");
check(
  (await laptop.locator("body").innerText()).toLowerCase().includes("amazing grace · 3"),
  "the computer's Present follows the phone that signed in from the QR",
);
await ada1.ctx.close();

if (supabaseMode) await ensureAccount(cyEmail, "Cy");
const cy = await scanAndSignIn(cyEmail, "may not control");
await cy.page.getByRole("button", { name: "Pin Chorus", exact: true }).waitFor({ timeout: 20000 }).catch(() => {});
const cyAt = new URL(cy.page.url());
check(
  cyAt.pathname === joinPath &&
    (await cy.page.getByRole("button", { name: "Pin Chorus", exact: true }).count()) === 1 &&
    (await cy.page.getByRole("link", { name: "Sign in to control", exact: true }).count()) === 0,
  `a person who may not control comes back to the Follower view of that Live session (${cyAt.pathname})`,
);
await cy.page.screenshot({ path: out + "q2-qr-sign-in-follower.png" });
await cy.ctx.close();

const late = await browser.newContext({ viewport: { width: 390, height: 844 } });
const latePage = await late.newPage();
await latePage.goto(base + joinPath, { waitUntil: "networkidle" });
const lateLink = latePage.getByRole("link", { name: "Sign in to control", exact: true });
await lateLink.waitFor({ timeout: 20000 });
const live = await liveNow();
if (supabaseMode) {
  await api("POST", `/live/${live.id}/end`, ada.token);
  await latePage.goto(await loginLink(ada.email, joinPath), { waitUntil: "networkidle" });
} else {
  await lateLink.click();
  await latePage.waitForURL(/\/login\?/);
  await api("POST", `/live/${live.id}/end`, ada.token);
  await latePage.getByPlaceholder("email address").fill(ada.email);
  await latePage.getByRole("button", { name: "sign in", exact: true }).click();
}
await untilBody(latePage, "This session has ended.");
check(
  (await latePage.locator("body").innerText()).includes("This session has ended."),
  "a phone that signs in after the Live session ended is told it has ended",
);
await late.close();

console.log("ERRORS", JSON.stringify(laptop.errors));
await browser.close();
