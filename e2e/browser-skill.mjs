import { execFileSync, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { homedir } from "node:os";
import { base, recordViewers, recordsViewers } from "./lib.mjs";
import { viewersInProfile } from "./viewers.mjs";

export function startSkill() {
  const state = new URL("./.skill-state/", import.meta.url).pathname;
  const profile = process.env.CLAUDE_BROWSER_PROFILE_DIR ?? `${state}profile`;
  const viewers = () => (recordsViewers ? viewersInProfile(profile, base) : []);
  if (!process.env.CLAUDE_BROWSER_PROFILE_DIR) recordViewers(viewers());
  rmSync(`${state}profile`, { recursive: true, force: true });
  const before = new Set(viewers());
  const harvest = () => recordViewers(viewers().filter((id) => !before.has(id)));
  const proc = spawn("node", [`${homedir()}/.claude/skills/browser/server.mjs`], {
    stdio: ["pipe", "pipe", "inherit"],
    env: {
      ...process.env,
      CLAUDE_BROWSER_PROFILE_DIR: process.env.CLAUDE_BROWSER_PROFILE_DIR ?? `${state}profile`,
      CLAUDE_BROWSER_STATE_DIR: process.env.CLAUDE_BROWSER_STATE_DIR ?? `${state}state`,
    },
  });
  let buf = "";
  let next = 1;
  const waiting = new Map();
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      const w = waiting.get(msg.id);
      if (w) {
        waiting.delete(msg.id);
        w(msg);
      }
    }
  });
  const rpc = (method, params) =>
    new Promise((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  const call = async (name, args = {}) => {
    const msg = await rpc("tools/call", { name, arguments: name === "browser_click" ? { timeout_ms: 15000, ...args } : args });
    harvest();
    const text = msg.result?.content?.[0]?.text ?? JSON.stringify(msg.error);
    if (msg.result?.isError || msg.error) throw new Error(`${name}: ${text}`);
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };
  return {
    async init() {
      await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {} });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    },
    call,
    async stop() {
      await call("browser_list_tabs").catch(() => null);
      proc.kill("SIGTERM");
      try {
        execFileSync("pkill", ["-f", `user-data-dir=${state}profile`]);
      } catch {}
      for (let i = 0; i < 40; i++) {
        try {
          execFileSync("pgrep", ["-f", `user-data-dir=${state}profile`]);
        } catch {
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      harvest();
    },
  };
}

export const pageText = (r) => JSON.stringify(r?.snapshot ?? r).toLowerCase();

export async function untilText(read, ready, ms = 15000) {
  const end = Date.now() + ms;
  let text = await read();
  while (!ready(text) && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 500));
    text = await read();
  }
  return text;
}
