import { beforeEach, describe, expect, it } from "vitest";
import { loadPins, pinsIn, savePins, togglePin } from "../sheet-pins";

describe("pins on the Sheet page", () => {
  beforeEach(() => localStorage.clear());

  it("pins up to two sections, a third replacing the one pinned first", () => {
    let pins = togglePin([], "Chorus#0");
    pins = togglePin(pins, "Bridge#0");
    expect(pins).toEqual(["Chorus#0", "Bridge#0"]);
    expect(togglePin(pins, "Verse 1#0")).toEqual(["Bridge#0", "Verse 1#0"]);
  });

  it("pressing a pinned section again unpins it", () => {
    expect(togglePin(["Chorus#0", "Bridge#0"], "Chorus#0")).toEqual(["Bridge#0"]);
  });

  it("keeps only pins whose section is still in the song", () => {
    expect(pinsIn(["Chorus#0", "Tag#0"], ["Verse 1#0", "Chorus#0"])).toEqual(["Chorus#0"]);
  });

  it("remembers each song's pins in this browser", () => {
    savePins("song-a", ["Chorus#0", "Bridge#0"]);
    savePins("song-b", ["Verse 1#0"]);
    expect(loadPins("song-a")).toEqual(["Chorus#0", "Bridge#0"]);
    expect(loadPins("song-b")).toEqual(["Verse 1#0"]);
    savePins("song-a", []);
    expect(loadPins("song-a")).toEqual([]);
    expect(loadPins("song-b")).toEqual(["Verse 1#0"]);
  });

  it("reads nothing from a damaged store", () => {
    localStorage.setItem("ow-sheet-pins", "{not json");
    expect(loadPins("song-a")).toEqual([]);
    localStorage.setItem("ow-sheet-pins", JSON.stringify({ "song-a": "Chorus#0" }));
    expect(loadPins("song-a")).toEqual([]);
  });
});
