import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

const calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push(`${init.method ?? "GET"} ${url}`);
  return new Response(
    JSON.stringify({
      signin: "supabase",
      liveChannel: "supabase",
      supabaseUrl: "https://prod-ref.supabase.test",
      supabasePublishableKey: "sb_publishable_test",
      providers: ["google"],
    }),
  );
};
process.env.OW_E2E_TARGET = "prod";
delete process.env.OW_E2E_BASE;
const lib = await import("../lib.mjs");

test("the prod target loads without reading any secret", () => {
  assert.equal(lib.target.name, "prod");
  assert.equal(lib.env.OW_SUPABASE_SECRET_KEY, undefined);
});

test("no helper can create an account on prod", async () => {
  await assert.rejects(lib.person("someone@example.test", "Someone"), /Refused on prod/);
  await assert.rejects(lib.ensureAccount("someone@example.test"), /Refused on prod/);
  await assert.rejects(lib.loginLink("someone@example.test"), /Refused on prod/);
});

test("no helper can change data on prod", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    await assert.rejects(lib.api(method, "/workspaces/x/items", "token", {}), /Refused on prod/);
  }
  assert.deepEqual(await lib.removeTestAccounts(), { removed: 0, viewers: 0, failed: [] });
});

test("no anonymous sign-in is recorded or looked for on prod", () => {
  assert.equal(lib.recordsViewers, false);
  assert.equal(lib.recordViewers(["0b3c2f6e-1d2a-4c5b-8e9f-0a1b2c3d4e5f"]), 0);
  assert.equal(existsSync(lib.ledger), false);
  lib.noteViewersBefore();
  assert.equal(lib.recordViewersSince(), null);
  assert.equal(existsSync(lib.ledger), false);
});

test("only the config was fetched", () => {
  assert.deepEqual(calls, ["GET https://openworship.vercel.app/api/config"]);
});
