import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { groupSlides } from "@/lib/sections";
import type { Slide } from "@/lib/types";

const DIR = resolve(__dirname, "../../../../backend/tests/fixtures");

describe("the section keys the backend must match", () => {
  it("are what groupSlides makes", () => {
    const cases = JSON.parse(readFileSync(`${DIR}/sections.json`, "utf8")) as Record<
      string,
      Slide[]
    >;
    const keys = Object.fromEntries(
      Object.entries(cases).map(([name, slides]) => [name, groupSlides(slides).map((g) => g.key)]),
    );
    const file = `${DIR}/sections-expected.json`;
    if (process.env.UPDATE_SCRIPTURE_FIXTURES)
      writeFileSync(file, JSON.stringify(keys, null, 1) + "\n");
    expect(keys).toEqual(JSON.parse(readFileSync(file, "utf8")));
  });
});
