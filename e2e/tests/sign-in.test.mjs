import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../", import.meta.url);

test("every script signs in through lib.mjs, so it signs in on Local and on Dev", () => {
  const own = readdirSync(dir)
    .filter((f) => f.endsWith(".mjs") && f !== "lib.mjs")
    .filter((f) => readFileSync(new URL(f, dir), "utf8").includes("ow-local-session"));
  assert.deepEqual(own, []);
});
