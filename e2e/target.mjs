import { existsSync, readFileSync } from "node:fs";

export const targets = {
  local: { name: "local", base: "http://localhost:5173", envFile: null, signin: "local", writes: true },
  dev: {
    name: "dev",
    base: "https://openworship-dev.vercel.app",
    envFile: "backend/.env.dev",
    signin: "supabase",
    writes: true,
  },
  prod: {
    name: "prod",
    base: "https://openworship.vercel.app",
    envFile: "backend/.env.production",
    signin: "supabase",
    writes: false,
  },
};

export const readOnlyKeys = ["OW_SUPABASE_URL", "OW_SUPABASE_PUBLISHABLE_KEY"];
export const readOnlyScripts = ["deployed.mjs"];

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function resolveTarget(env = process.env) {
  const name = env.OW_E2E_TARGET || "local";
  const target = targets[name];
  if (!target) throw new Error(`OW_E2E_TARGET must be local, dev or prod, not "${name}"`);
  const override = env.OW_E2E_BASE?.replace(/\/$/, "");
  if (!override) return { ...target };
  if (name !== "local") {
    throw new Error(`OW_E2E_BASE is only for a local app on another port; the ${name} target always uses ${target.base}`);
  }
  if (!localHosts.has(new URL(override).hostname)) {
    throw new Error(`OW_E2E_BASE must be a local address, not ${override}; use OW_E2E_TARGET=dev or prod for a deployed app`);
  }
  return { ...target, base: override };
}

export function mustWrite(target, what) {
  if (!target.writes) throw new Error(`Refused on ${target.name}: ${what}. The ${target.name} target only reads.`);
}

export function checkConfig(target, config) {
  if (config.signin !== target.signin) {
    throw new Error(`${target.base} signs in with "${config.signin}", but the ${target.name} target expects "${target.signin}"`);
  }
}

export function parseEnv(text) {
  return Object.fromEntries(
    text
      .split("\n")
      .map((l) => l.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2].trim()]),
  );
}

export function loadEnv(target, root) {
  if (!target.envFile) return {};
  const file = new URL(target.envFile, root);
  if (!existsSync(file)) throw new Error(`${target.envFile} is missing; the ${target.name} target reads its keys from it`);
  const all = parseEnv(readFileSync(file, "utf8"));
  if (target.writes) return all;
  return Object.fromEntries(readOnlyKeys.filter((k) => k in all).map((k) => [k, all[k]]));
}

export function scriptsFor(target, files) {
  const helpers = new Set(["lib.mjs", "run-all.mjs", "browser-skill.mjs", "target.mjs", "accounts.mjs", "viewers.mjs"]);
  const scripts = files.filter((f) => f.endsWith(".mjs") && !helpers.has(f));
  if (!target.writes) return scripts.filter((f) => readOnlyScripts.includes(f));
  if (target.signin === "local") return scripts.filter((f) => !["hosted.mjs", ...readOnlyScripts].includes(f));
  return scripts;
}
