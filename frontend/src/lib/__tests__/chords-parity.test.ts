import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { guessKey, isChordToken, parseChordLine } from "@/lib/chords";

const DIR = resolve(__dirname, "../../../../backend/tests/fixtures");
const SONGS = resolve(__dirname, "../../../public/songs-en.json");

describe("the chord rule the server must match", () => {
  it("is what the app reads as a chord, and the key it works out", () => {
    const cases = JSON.parse(readFileSync(`${DIR}/chords.json`, "utf8")) as {
      tokens: string[];
      lines: string[];
    };
    const songs = JSON.parse(readFileSync(SONGS, "utf8")) as { lyrics: string }[];
    const keys: Record<string, string> = {};
    songs.forEach((s, i) => {
      const key = guessKey(s.lyrics);
      if (key) keys[i] = key;
    });
    const found = {
      tokens: Object.fromEntries(cases.tokens.map((t) => [t, isChordToken(t)])),
      lines: Object.fromEntries(
        cases.lines.map((l) => [l, parseChordLine(l).chords.map((c) => c.chord)]),
      ),
      keys,
    };
    const file = `${DIR}/chords-expected.json`;
    if (process.env.UPDATE_SCRIPTURE_FIXTURES)
      writeFileSync(file, JSON.stringify(found, null, 1) + "\n");
    expect(found).toEqual(JSON.parse(readFileSync(file, "utf8")));
  });
});
