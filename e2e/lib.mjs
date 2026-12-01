import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";
import { checkConfig, loadEnv, mustWrite, resolveTarget } from "./target.mjs";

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

async function supabaseAccount(email, name) {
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
  const session = await sessionFor(email);
  if (!session) throw new Error(`signing in ${email} failed`);
  return session;
}

export async function ensureAccount(email, name = "") {
  mustWrite(target, "creating an account");
  if (supabaseMode) await supabaseAccount(email, name);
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

async function hashFor(email) {
  const r = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ type: "magiclink", email }),
  });
  if (!r.ok) return null;
  const d = await r.json();
  return d.hashed_token ?? d.properties?.hashed_token ?? null;
}

async function sessionFor(email) {
  const hash = await hashFor(email);
  if (!hash) return null;
  const r = await fetch(`${supabaseUrl}/auth/v1/verify`, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "magiclink", token_hash: hash }),
  });
  return r.ok ? r.json() : null;
}

export async function removeTestAccounts() {
  if (!supabaseMode || !target.writes || !existsSync(ledger)) return { removed: 0, failed: [] };
  const seen = new Set();
  const failed = [];
  let removed = 0;
  for (const line of readFileSync(ledger, "utf8").split("\n").filter(Boolean)) {
    const { id, email } = JSON.parse(line);
    if (seen.has(id)) continue;
    seen.add(id);
    const token = (await sessionFor(email))?.access_token;
    if (token) await api("DELETE", "/me", token).catch(() => {});
    const r = await fetch(`${supabaseUrl}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: adminHeaders() });
    if (r.ok || r.status === 404) removed += 1;
    else failed.push(email);
  }
  writeFileSync(ledger, "");
  return { removed, failed };
}

export const randomName = (prefix) => `${prefix}-${Date.now()}-${randomBytes(2).toString("hex")}`;

export async function launch() {
  return chromium.launch({ channel: "msedge", headless: true });
}

export async function signedInPage(browser, p, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  if (supabaseMode) {
    const ref = new URL(supabaseUrl).hostname.split(".")[0];
    await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(p.session)]);
  } else {
    await ctx.addInitScript((t) => localStorage.setItem("ow-local-session", t), p.token);
  }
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
