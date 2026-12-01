import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkConfig, loadEnv, mustWrite, resolveTarget, scriptsFor } from "../target.mjs";

const rootWith = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "ow-target-"));
  mkdirSync(join(dir, "backend"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "backend", name), text);
  return pathToFileURL(dir + "/");
};

test("local is the default target", () => {
  const t = resolveTarget({});
  assert.equal(t.name, "local");
  assert.equal(t.base, "http://localhost:5173");
  assert.equal(t.writes, true);
});

test("dev and prod point at their own deployed app", () => {
  assert.equal(resolveTarget({ OW_E2E_TARGET: "dev" }).base, "https://openworship-dev.vercel.app");
  assert.equal(resolveTarget({ OW_E2E_TARGET: "prod" }).base, "https://openworship.vercel.app");
  assert.equal(resolveTarget({ OW_E2E_TARGET: "dev" }).writes, true);
  assert.equal(resolveTarget({ OW_E2E_TARGET: "prod" }).writes, false);
});

test("an unknown target is refused", () => {
  assert.throws(() => resolveTarget({ OW_E2E_TARGET: "online" }), /local, dev or prod/);
});

test("OW_E2E_BASE moves the local target to another port", () => {
  assert.equal(resolveTarget({ OW_E2E_BASE: "http://localhost:5183/" }).base, "http://localhost:5183");
  assert.equal(resolveTarget({ OW_E2E_BASE: "http://127.0.0.1:5183" }).base, "http://127.0.0.1:5183");
});

test("OW_E2E_BASE cannot point the local target at a deployed app", () => {
  assert.throws(() => resolveTarget({ OW_E2E_BASE: "https://openworship.vercel.app" }), /local address/);
  assert.throws(() => resolveTarget({ OW_E2E_BASE: "https://openworship-dev.vercel.app" }), /local address/);
});

test("OW_E2E_BASE cannot move dev or prod", () => {
  for (const name of ["dev", "prod"]) {
    assert.throws(
      () => resolveTarget({ OW_E2E_TARGET: name, OW_E2E_BASE: "http://localhost:5183" }),
      /only for a local app/,
    );
  }
});

test("prod refuses every write", () => {
  const prod = resolveTarget({ OW_E2E_TARGET: "prod" });
  assert.throws(() => mustWrite(prod, "creating an account"), /Refused on prod: creating an account/);
  assert.doesNotThrow(() => mustWrite(resolveTarget({ OW_E2E_TARGET: "dev" }), "creating an account"));
  assert.doesNotThrow(() => mustWrite(resolveTarget({}), "creating an account"));
});

test("a target refuses an app that signs in the other way", () => {
  assert.throws(() => checkConfig(resolveTarget({}), { signin: "supabase" }), /expects "local"/);
  assert.throws(() => checkConfig(resolveTarget({ OW_E2E_TARGET: "dev" }), { signin: "local" }), /expects "supabase"/);
  assert.doesNotThrow(() => checkConfig(resolveTarget({ OW_E2E_TARGET: "prod" }), { signin: "supabase" }));
});

test("local reads no keys file", () => {
  assert.deepEqual(loadEnv(resolveTarget({}), rootWith({ ".env.dev": "OW_SUPABASE_URL=https://dev.test\n" })), {});
});

test("dev reads every key from backend/.env.dev", () => {
  const root = rootWith({
    ".env.dev": "OW_SUPABASE_URL=https://dev.test\nOW_SUPABASE_SECRET_KEY=sb_secret_dev\n", // check-commit: fake-secret
    ".env.production": "OW_SUPABASE_URL=https://prod.test\n",
  });
  assert.deepEqual(loadEnv(resolveTarget({ OW_E2E_TARGET: "dev" }), root), {
    OW_SUPABASE_URL: "https://dev.test",
    OW_SUPABASE_SECRET_KEY: "sb_secret_dev", // check-commit: fake-secret
  });
});

test("prod reads only the public keys from backend/.env.production", () => {
  const root = rootWith({
    ".env.production":
      "OW_SUPABASE_URL=https://prod.test\nOW_SUPABASE_PUBLISHABLE_KEY=sb_publishable_x\nOW_SUPABASE_SECRET_KEY=sb_secret_prod\nOW_DATABASE_URL=postgres://p\n", // check-commit: fake-secret
  });
  assert.deepEqual(loadEnv(resolveTarget({ OW_E2E_TARGET: "prod" }), root), {
    OW_SUPABASE_URL: "https://prod.test",
    OW_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  });
});

test("a missing keys file is named", () => {
  assert.throws(() => loadEnv(resolveTarget({ OW_E2E_TARGET: "dev" }), rootWith({})), /backend\/\.env\.dev is missing/);
});

test("each target runs its own scripts", () => {
  const files = ["accounts.mjs", "browser-skill.mjs", "deployed.mjs", "hosted.mjs", "lib.mjs", "live-session.mjs", "run-all.mjs", "target.mjs", "photo.png"];
  assert.deepEqual(scriptsFor(resolveTarget({}), files), ["live-session.mjs"]);
  assert.deepEqual(scriptsFor(resolveTarget({ OW_E2E_TARGET: "dev" }), files), ["deployed.mjs", "hosted.mjs", "live-session.mjs"]);
  assert.deepEqual(scriptsFor(resolveTarget({ OW_E2E_TARGET: "prod" }), files), ["deployed.mjs"]);
});
