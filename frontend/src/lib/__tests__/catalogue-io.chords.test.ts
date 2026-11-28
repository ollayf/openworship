import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "@/test/db-utils";
import { buildPhytoFile, migratePhytoFile } from "../catalogue-io";
import type { Set as PhytoSet } from "../types";

// Chord config lives on the Set alongside `template`, so it rides through the
// .phyto file for free — but "for free" is exactly the kind of assumption that
// silently breaks. Losing it would strand a song's chords: the bracket text
// survives inside slides, but key/display/hidden would be gone, so chords would
// vanish from the phone view until manually re-enabled.
const chordedSet: PhytoSet = {
  id: "set-chords",
  name: "10,000 Reasons",
  kind: "song",
  slides: [{ id: "s1", kind: "lyric", lines: ["Bless the (C)Lord, O my (G)soul,"] }],
  chords: { key: "G", display: "numbers", hidden: true },
  createdAt: 1,
  updatedAt: 2,
};

beforeEach(async () => {
  await resetDb();
});

describe("catalogue .phyto round-trip carries chord config", () => {
  it("survives the file format unchanged", () => {
    const file = migratePhytoFile(JSON.parse(JSON.stringify(buildPhytoFile([chordedSet], []))));
    expect(file.sets[0].chords).toEqual({ key: "G", display: "numbers", hidden: true });
    expect(file.sets[0].slides[0].lines?.[0]).toBe("Bless the (C)Lord, O my (G)soul,");
  });

  it("leaves a v1 file's chordless sets undefined rather than inventing config", () => {
    const v1 = migratePhytoFile({
      version: 1,
      exported_at: "2020-01-01",
      sets: [{ ...chordedSet, chords: undefined }],
    });
    expect(v1.sets[0].chords).toBeUndefined();
  });
});
