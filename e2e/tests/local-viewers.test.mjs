import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

globalThis.fetch = async () => new Response(JSON.stringify({ signin: "local", liveChannel: "local" }));
process.env.OW_E2E_TARGET = "local";
delete process.env.OW_E2E_BASE;
const lib = await import("../lib.mjs");

test("the local target has no Supabase, so it records and removes no anonymous sign-in", async () => {
  assert.equal(lib.recordsViewers, false);
  const before = existsSync(lib.ledger);
  assert.equal(lib.recordViewers(["0b3c2f6e-1d2a-4c5b-8e9f-0a1b2c3d4e5f"]), 0);
  assert.equal(lib.recordViewersSince(), null);
  assert.equal(existsSync(lib.ledger), before);
  assert.deepEqual(await lib.removeTestAccounts(), { removed: 0, viewers: 0, failed: [] });
});
