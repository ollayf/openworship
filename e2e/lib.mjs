import { chromium } from "../frontend/node_modules/playwright/index.mjs";
export const base = "http://localhost:5173";
export const out = new URL("./.shots/", import.meta.url).pathname;
export const api = async (method, path, token, body) => {
  const r = await fetch("http://localhost:8000/api" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(path + " " + r.status + " " + t); return t ? JSON.parse(t) : null;
};
export async function person(email, name) {
  const { token } = await api("POST", "/dev/signin", null, { email, name });
  const me = await api("GET", "/me", token);
  return { token, me, ws: me.workspaces.find((w) => w.kind === "personal").id };
}
export async function launch() { return chromium.launch({ channel: "msedge", headless: true }); }
export async function signedInPage(browser, p, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript((t) => localStorage.setItem("ow-local-session", t), p.token);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => m.type() === "error" && page.errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => page.errors.push("PAGEERROR " + String(e).slice(0, 300)));
  return { ctx, page };
}
export const btns = async (page, l) => console.log(l, "|", (await page.locator("button:visible, a:visible, [role=menuitem]:visible").allInnerTexts()).map(s=>s.trim().replace(/\s+/g," ")).filter(Boolean).slice(0, 70).join(" | "));
export const check = (cond, msg) => { console.log((cond ? "PASS " : "FAIL ") + msg); if (!cond) process.exitCode = 1; };
