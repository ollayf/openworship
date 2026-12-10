import { beforeEach, describe, expect, it } from "vitest";
import {
  centeredTabScroll,
  loadPrefs,
  savePrefs,
  phoneQrColors,
  phoneQrUrl,
  phoneSetHasChords,
  type PhoneSet,
} from "@/lib/phone-viewer";

describe("phoneSetHasChords", () => {
  const song = (chords?: PhoneSet["chords"], lines = ["(G)Amazing (C)grace"]): PhoneSet =>
    ({
      id: "s1",
      title: "Song",
      type: "song",
      slides: [{ id: "a", lines }],
      chords,
    }) as PhoneSet;
  it("shows chords when the song's lines carry them", () => {
    expect(phoneSetHasChords(song({ key: "G", display: "letters" }))).toBe(true);
  });
  it("shows them even when an old Chords switch was saved off", () => {
    expect(phoneSetHasChords(song({ key: "G", display: "letters", hidden: true } as never))).toBe(
      true,
    );
  });
  it("shows them when the song has no saved chord setting", () => {
    expect(phoneSetHasChords(song(undefined))).toBe(true);
  });
  it("needs chord rows in the lyrics", () => {
    expect(phoneSetHasChords(song({ key: "G", display: "letters" }, ["Amazing grace"]))).toBe(
      false,
    );
  });
});

describe("phoneQrUrl", () => {
  it("keeps the /g link and drops query and hash", () => {
    expect(phoneQrUrl("https://phytoexp.live/g/grace-hk?x=1#top")).toBe(
      "https://phytoexp.live/g/grace-hk",
    );
  });
  it("leaves a clean link as is", () => {
    expect(phoneQrUrl("https://phyto.live/g/abc123")).toBe("https://phyto.live/g/abc123");
  });
});

describe("phoneQrColors", () => {
  it("dark: off-white dots on black", () => {
    expect(phoneQrColors(true)).toEqual({ fg: "#F5EFEF", bg: "#000000" });
  });
  it("light: ink dots on white", () => {
    expect(phoneQrColors(false)).toEqual({ fg: "#212121", bg: "#ffffff" });
  });
});

describe("centeredTabScroll", () => {
  // Strip 300 wide, content 1000 wide (max scroll 700).
  it("centres a middle tab in the strip", () => {
    // Tab at 500..600: centre 550, minus half the strip (150) = 400.
    expect(centeredTabScroll(500, 100, 300, 1000)).toBe(400);
  });
  it("first tabs stay at the start", () => {
    expect(centeredTabScroll(0, 100, 300, 1000)).toBe(0);
    expect(centeredTabScroll(80, 100, 300, 1000)).toBe(0);
  });
  it("last tabs stop at the end", () => {
    expect(centeredTabScroll(900, 100, 300, 1000)).toBe(700);
  });
  it("no scrolling when every tab fits", () => {
    expect(centeredTabScroll(200, 100, 300, 280)).toBe(0);
  });
});

describe("the Sheet page's chords choice", () => {
  beforeEach(() => localStorage.clear());
  it("shows chords to a reader who never chose", () => {
    expect(loadPrefs().showChords).toBe(true);
  });
  it("ignores the old setting, which was saved off with any other change", () => {
    localStorage.setItem("phyto-viewer-chords", "false");
    expect(loadPrefs().showChords).toBe(true);
  });
  it("keeps chords on when the reader changes something else", () => {
    savePrefs({ ...loadPrefs(), isDark: false });
    expect(loadPrefs()).toMatchObject({ isDark: false, showChords: true });
  });
  it("remembers a reader who hides them, and who shows them again", () => {
    savePrefs({ ...loadPrefs(), showChords: false });
    expect(loadPrefs().showChords).toBe(false);
    savePrefs({ ...loadPrefs(), isDark: false });
    expect(loadPrefs().showChords).toBe(false);
    savePrefs({ ...loadPrefs(), showChords: true });
    expect(loadPrefs().showChords).toBe(true);
  });
});
