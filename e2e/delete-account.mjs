import { readFileSync } from "node:fs";
import { base, api, person, launch, signedInPage, check, untilBody, supabaseMode, signInExists } from "./lib.mjs";

const p = await person(`gone-${Date.now()}@example.test`, "Gone");
const song = await api("POST", `/workspaces/${p.ws}/items`, p.token, {
  kind: "song",
  title: "Soon Gone",
  content: { slides: [{ id: "s1", kind: "lyric", section: "Verse 1", lines: ["A line that goes with the account"] }] },
});
const form = new FormData();
form.append("file", new Blob([readFileSync(new URL("./photo.png", import.meta.url))], { type: "image/png" }), "photo.png");
const uploaded = await fetch(`${base}/api/workspaces/${p.ws}/media`, { method: "POST", headers: { Authorization: `Bearer ${p.token}` }, body: form });
const picture = uploaded.ok ? base + (await uploaded.json()).url : null;
const pictureLoads = async () => {
  if (!picture) return false;
  const r = await fetch(picture);
  return r.ok && (r.headers.get("content-type") ?? "").startsWith("image/");
};
check(await pictureLoads(), "an uploaded picture loads through its link while the account exists");

const withOldSignIn = async (method, path, body) => {
  const r = await fetch(`${base}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${p.token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, detail: (await r.json().catch(() => null))?.detail };
};
const refusedAsDeleted = (r) => r.status === 401 && r.detail?.code === "account_deleted" && r.detail?.message === "This account was deleted.";

const isSignedOutHome = () => {
  const text = (el) => el.textContent.trim().toLowerCase();
  return (
    location.pathname === "/" &&
    [...document.querySelectorAll("a")].some((a) => text(a) === "sign in") &&
    ![...document.querySelectorAll("button")].some((b) => text(b) === "sign out")
  );
};
const signedOutHome = async (page) => {
  await page.waitForFunction(isSignedOutHome, null, { timeout: 15000 }).catch(() => {});
  return page.evaluate(isSignedOutHome);
};
const bodyOf = async (page) => (await page.locator("body").innerText()).replace(/\s+/g, " ").toLowerCase();

const browser = await launch();
try {
  const A = await signedInPage(browser, p);
  const sameBrowser = await A.ctx.newPage();
  const other = await signedInPage(browser, p);
  await A.page.goto(base + "/", { waitUntil: "networkidle" });
  await untilBody(A.page, "Soon Gone");
  await sameBrowser.goto(base + "/", { waitUntil: "networkidle" });
  await untilBody(sameBrowser, "Soon Gone");
  await other.page.goto(`${base}/set/${song.id}`, { waitUntil: "networkidle" });
  check((await bodyOf(A.page)).includes("soon gone") && (await bodyOf(sameBrowser)).includes("soon gone"), "two tabs and another device are signed in to the same account");

  await A.page.getByRole("button", { name: /^settings$/i }).click();
  await A.page.getByRole("button", { name: `Delete ${p.email}` }).click();
  await A.page.locator('input[type="email"]').fill(p.email);
  await A.page.getByRole("button", { name: /delete forever/i }).click();
  check(await signedOutHome(A.page), "the tab that deleted the account ends signed out on the home page");

  check(refusedAsDeleted(await withOldSignIn("GET", "/me")), "the old sign-in is refused: This account was deleted.");
  if (supabaseMode) check((await signInExists(p.me.user.id)) === false, "the person's sign-in is gone at the provider");
  check(picture !== null && !(await pictureLoads()), "the uploaded picture's link no longer works");

  await sameBrowser.evaluate(() => window.dispatchEvent(new Event("focus")));
  check(await signedOutHome(sameBrowser), "another tab in the same browser ends signed out on the home page");
  check(!(await bodyOf(sameBrowser)).includes("you've been signed out"), "and it is not asked to sign in again to save edits");

  await other.page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await untilBody(other.page, "this account was deleted");
  check((await bodyOf(other.page)).includes("this account was deleted"), "another device still signed in is told the account was deleted");
  check(await signedOutHome(other.page), "and it ends signed out on the home page");
  check(!(await bodyOf(other.page)).includes("you've been signed out"), "without the signed-out dialog");

  await other.page.reload({ waitUntil: "networkidle" });
  check(await signedOutHome(other.page), "opening the app again with the old sign-in ends signed out on the home page, not stuck");
  check(!(await bodyOf(other.page)).includes("soon gone"), "and shows none of the deleted account's content");

  const made = await withOldSignIn("POST", "/workspaces", { name: "Back again" });
  check(refusedAsDeleted(made), "the old sign-in cannot create anything");
  check(refusedAsDeleted(await withOldSignIn("GET", "/me")), "the other tab's requests did not bring the account back");
} finally {
  await browser.close();
}
