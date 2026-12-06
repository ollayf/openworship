import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(__dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" ? [] : files(path);
    return /\.(tsx?|css)$/.test(e.name) && !/\.test\./.test(e.name) ? [path] : [];
  });
}

describe("no Donate link", () => {
  it("no page links to /donate, which does not exist", () => {
    const found = files(SRC).filter((f) => /["'`(]\/donate\b/.test(readFileSync(f, "utf8")));
    expect(found).toEqual([]);
  });

  it("nothing is marked as a giving part any more", () => {
    const found = files(SRC)
      .filter((f) => /\.(tsx|css)$/.test(f))
      .filter((f) => /data-giving|giving\?:/.test(readFileSync(f, "utf8")));
    expect(found).toEqual([]);
  });
});
