import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";
import { checkConfig, loadEnv, mustWrite, resolveTarget } from "./target.mjs";
import { removeAccounts, sessionFor as signInSession, signInExists as accountSignInExists } from "./accounts.mjs";
import { addViewers, isSignUp, readLedger, removeViewers, signUpAnswer, viewersInProfile, viewersInState } from "./viewers.mjs";

export const target = resolveTarget();
export const base = target.base;
export const out = new URL("./.shots/", import.meta.url).pathname;
export const ledger = new URL(`./.shots/accounts-${target.name}.jsonl`, import.meta.url).pathname;

const config = await (await fetch(`${base}/api/config`)).json();
checkConfig(target, config);
export const supabaseMode = target.signin === "supabase";

export const root = new URL("../", import.meta.url);
export const env = target.writes ? loadEnv(target, root) : {};
export const supabaseUrl = supabaseMode ? new URL(config.supabaseUrl).origin : "";
const publishableKey = config.supabasePublishableKey ?? "";
const adminHeaders = () => {
  mustWrite(target, "using the Supabase secret key");
  const key = env.OW_SUPABASE_SECRET_KEY;
  if (!key) throw new Error(`OW_SUPABASE_SECRET_KEY is missing from ${target.envFile}`);
  return {
    apikey: key,
    ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }),
    "Content-Type": "application/json",
  };
};
const accounts = { fetch: (...a) => fetch(...a), base, supabaseUrl, publishableKey, adminHeaders };
const sessionFor = (email) => signInSession(accounts, email);
export const signInExists = (id) => accountSignInExists(accounts, id);

export const api = async (method, path, token, body) => {
  if (method !== "GET") mustWrite(target, `${method} ${path}`);
  const r = await fetch(`${base}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  if (!r.ok) throw new Error(path + " " + r.status + " " + t);
  return t ? JSON.parse(t) : null;
};

async function createSupabaseAccount(email, name) {
  mustWrite(target, "creating an account");
  const created = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      email,
      password: randomBytes(18).toString("base64url"),
      email_confirm: true,
      user_metadata: { full_name: name },
    }),
  });
  if (created.ok) {
    const user = await created.json();
    mkdirSync(out, { recursive: true });
    appendFileSync(ledger, JSON.stringify({ id: user.id, email }) + "\n");
  } else if (created.status !== 422) {
    throw new Error(`creating ${email}: ${created.status} ${await created.text()}`);
  }
}

async function supabaseAccount(email, name) {
  await createSupabaseAccount(email, name);
  const session = await sessionFor(email);
  if (!session) throw new Error(`signing in ${email} failed`);
  return session;
}

export async function ensureAccount(email, name = "") {
  mustWrite(target, "creating an account");
  if (supabaseMode) await createSupabaseAccount(email, name);
}

export async function person(email, name) {
  mustWrite(target, "signing a test person in");
  let token;
  let session = null;
  if (supabaseMode) {
    session = await supabaseAccount(email, name);
    token = session.access_token;
  } else {
    ({ token } = await api("POST", "/dev/signin", null, { email, name }));
  }
  const me = await api("GET", "/me", token);
  return { token, session, email, me, ws: me.workspaces.find((w) => w.kind === "personal").id };
}

export async function loginLink(email, next = "/") {
  mustWrite(target, "making a login link");
  if (!supabaseMode) throw new Error("loginLink is for the dev target");
  const r = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ type: "magiclink", email }),
  });
  if (!r.ok) throw new Error(`login link for ${email}: ${r.status} ${await r.text()}`);
  const d = await r.json();
  const hash = d.hashed_token ?? d.properties?.hashed_token;
  if (!hash) throw new Error(`no login token for ${email}`);
  return `${base}/auth/callback?token_hash=${encodeURIComponent(hash)}&type=magiclink&next=${encodeURIComponent(next)}`;
}

export const recordsViewers = supabaseMode && target.writes;

export function recordViewers(ids) {
  if (!recordsViewers || !ids.length) return 0;
  return addViewers(ledger, ids);
}

export const skillProfile = process.env.CLAUDE_BROWSER_PROFILE_DIR?.trim() || join(homedir(), ".claude", "browser-profile");
const seenFile = `${out}viewers-seen-${target.name}.json`;

export function noteViewersBefore(profile = skillProfile) {
  if (!recordsViewers || existsSync(seenFile)) return;
  mkdirSync(out, { recursive: true });
  writeFileSync(seenFile, JSON.stringify(viewersInProfile(profile, base)));
}

export function recordViewersSince(profile = skillProfile) {
  if (!recordsViewers || !existsSync(seenFile)) return null;
  const seen = new Set(JSON.parse(readFileSync(seenFile, "utf8")));
  const added = recordViewers(viewersInProfile(profile, base).filter((id) => !seen.has(id)));
  rmSync(seenFile);
  return added;
}

export async function removeTestAccounts() {
  if (!supabaseMode || !target.writes || !existsSync(ledger)) return { removed: 0, viewers: 0, failed: [] };
  const lines = readLedger(ledger);
  const people = await removeAccounts(accounts, lines.filter((l) => !l.anonymous));
  const viewers = await removeViewers(accounts, lines.filter((l) => l.anonymous));
  const keep = [...people.keep, ...viewers.keep];
  writeFileSync(ledger, keep.map((l) => JSON.stringify(l) + "\n").join(""));
  return { removed: people.removed, viewers: viewers.removed, failed: [...people.failed, ...viewers.failed] };
}

export const randomName = (prefix) => `${prefix}-${Date.now()}-${randomBytes(2).toString("hex")}`;

const watched = new WeakSet();

async function viewersOf(ctx) {
  const state = await ctx.storageState().catch(() => null);
  recordViewers(viewersInState(state, base));
}

function watchViewers(ctx) {
  if (watched.has(ctx)) return ctx;
  watched.add(ctx);
  ctx.on("response", (r) => {
    if (!isSignUp(supabaseUrl, r.request().method(), r.url())) return;
    r.json()
      .then((body) => recordViewers([signUpAnswer(r.status(), body)]))
      .catch(() => {});
  });
  const close = ctx.close.bind(ctx);
  ctx.close = async (...a) => {
    await viewersOf(ctx);
    return close(...a);
  };
  return ctx;
}

export async function launch() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  if (!recordsViewers) return browser;
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => watchViewers(await newContext(...a));
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...a) => {
    const page = await newPage(...a);
    watchViewers(page.context());
    return page;
  };
  const close = browser.close.bind(browser);
  browser.close = async (...a) => {
    await Promise.all(browser.contexts().map(viewersOf));
    return close(...a);
  };
  return browser;
}

export async function signIn(ctx, p) {
  if (supabaseMode) {
    const ref = new URL(supabaseUrl).hostname.split(".")[0];
    await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(p.session)]);
  } else {
    await ctx.addInitScript((t) => localStorage.setItem("ow-local-session", t), p.token);
  }
}

export async function signedInPage(browser, p, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  await signIn(ctx, p);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => m.type() === "error" && page.errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => page.errors.push("PAGEERROR " + String(e).slice(0, 300)));
  return { ctx, page };
}

export const btns = async (page, l) =>
  console.log(
    l,
    "|",
    (await page.locator("button:visible, a:visible, [role=menuitem]:visible").allInnerTexts())
      .map((s) => s.trim().replace(/\s+/g, " "))
      .filter(Boolean)
      .slice(0, 70)
      .join(" | "),
  );

export const check = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) process.exitCode = 1;
};

export const untilBody = (page, ...words) =>
  page
    .waitForFunction(
      (want) => {
        const text = document.body.innerText.replace(/\s+/g, " ").toLowerCase();
        return want.every((w) => text.includes(w));
      },
      words.map((w) => w.toLowerCase()),
      { timeout: 15000 },
    )
    .catch(() => {});
