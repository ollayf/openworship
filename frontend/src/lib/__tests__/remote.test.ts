import { describe, expect, it } from "vitest";
import { reconnectDelay } from "../remote-protocol";
import { centredIndex, gatheringRun, runIndex, slotSections, stepRun } from "../remote-run";
import type { Set as PhytoSet, Slide } from "../types";

const lyric = (id: string, section?: string): Slide => ({ id, kind: "lyric", section });
const song = (id: string, slides: Slide[]): PhytoSet => ({
  id,
  name: id,
  kind: "song",
  slides,
  createdAt: 0,
  updatedAt: 0,
});

describe("reconnecting", () => {
  it("backs off to 10 seconds", () => {
    expect([0, 1, 2, 3, 4, 9].map(reconnectDelay)).toEqual([1000, 2000, 4000, 8000, 10000, 10000]);
  });
});

describe("gathering run", () => {
  const sets = {
    s1: song("s1", [lyric("v", "Verse"), lyric("c", "Chorus")]),
    s2: song("s2", [lyric("x")]),
  };

  it("plays each set in its arrangement, sets one after another", () => {
    const run = gatheringRun(["s1", "missing", "s2"], sets, {
      s1: ["Verse#0", "Chorus#0", "Chorus#0"],
    });
    expect(run.map((p) => `${p.setId}:${p.slideId}:${p.occ}`)).toEqual([
      "s1:v:0",
      "s1:c:0",
      "s1:c:1",
      "s2:x:0",
    ]);
    expect(run[3].slot).toBe(2);
  });

  it("leaves out hidden sections", () => {
    const run = gatheringRun(["s1"], sets, {}, { s1: ["Verse#0"] });
    expect(run.map((p) => p.slideId)).toEqual(["c"]);
  });

  it("finds the live slide, repeats included", () => {
    const run = gatheringRun(["s1", "s2"], sets, { s1: ["Verse#0", "Chorus#0", "Chorus#0"] });
    expect(runIndex(run, { setId: "s1", slideId: "c", slideOcc: 1 })).toBe(2);
    expect(runIndex(run, { setId: "s1", slideId: "c", slideOcc: 5 })).toBe(1);
    expect(runIndex(run, { setId: null, slideId: null })).toBe(-1);
  });

  it("steps across sets and stops at the ends", () => {
    const run = gatheringRun(["s1", "s2"], sets);
    expect(stepRun(run, -1, 1)).toEqual(run[0]);
    expect(stepRun(run, -1, -1)).toBeNull();
    expect(stepRun(run, 1, 1)?.setId).toBe("s2");
    expect(stepRun(run, 2, 1)).toBeNull();
    expect(stepRun(run, 0, -1)).toBeNull();
  });

  it("lists a set's sections in play order with their first slide", () => {
    const two = {
      s1: song("s1", [lyric("v1", "Verse"), lyric("v2", "Verse"), lyric("c", "Chorus")]),
      s2: song("s2", [lyric("x")]),
    };
    const run = gatheringRun(["s1", "s2"], two, { s1: ["Chorus#0", "Verse#0", "Chorus#0"] });
    expect(slotSections(run, 0)).toEqual([
      { entryKey: "Chorus#0@0", sectionKey: "Chorus#0", start: 0, end: 0 },
      { entryKey: "Verse#0@0", sectionKey: "Verse#0", start: 1, end: 2 },
      { entryKey: "Chorus#0@1", sectionKey: "Chorus#0", start: 3, end: 3 },
    ]);
    expect(run[0].named).toBe(true);
    expect(run[4].named).toBe(false);
    expect(slotSections(run, 1).map((s) => s.start)).toEqual([4]);
  });

  it("picks the item nearest the scroller's middle", () => {
    const items = [0, 1, 2, 3].map((i) => ({ left: i * 100, width: 100 }));
    expect(centredIndex(items, 0, 100)).toBe(0);
    expect(centredIndex(items, 160, 100)).toBe(2);
    expect(centredIndex([], 0, 100)).toBe(-1);
  });
});
