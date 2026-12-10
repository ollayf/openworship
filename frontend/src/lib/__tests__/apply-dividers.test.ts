import { describe, expect, it } from "vitest";
import { applyDividers, dividePasted, dividePastedLines } from "../apply-dividers";
import { normaliseChordSheet } from "../chords";

// Regression test for a bug where re-running applyDividers on already-divided
// text (which every search-result import produces once) was a no-op: the
// "lines per slide" arrows appeared to work — the confirmation dialog fired —
// but the dividers never actually moved.
describe("applyDividers", () => {
  const raw =
    "Bless the Lord O my soul\nO my soul\nWorship His holy name\nSing like never before\nO my soul\nIll worship Your holy name";

  it("divides fresh text by linesPer", () => {
    expect(applyDividers(raw, 2)).toBe(
      "Bless the Lord O my soul\nO my soul\n---\nWorship His holy name\nSing like never before\n---\nO my soul\nIll worship Your holy name",
    );
  });

  it("re-divides already-divided text when linesPer changes", () => {
    const dividedBy2 = applyDividers(raw, 2);
    const dividedBy3 = applyDividers(dividedBy2, 3);
    expect(dividedBy3).toBe(
      "Bless the Lord O my soul\nO my soul\nWorship His holy name\n---\nSing like never before\nO my soul\nIll worship Your holy name",
    );
    // Genuinely different structure, not the old grouping surviving untouched.
    expect(dividedBy3).not.toBe(dividedBy2);
  });

  it("round-trips back to the original grouping", () => {
    const dividedBy3 = applyDividers(applyDividers(raw, 2), 3);
    expect(applyDividers(dividedBy3, 2)).toBe(applyDividers(raw, 2));
  });

  it("keeps a chord-only line riding along without using up the quota", () => {
    const withChords =
      "[Verse 1]\n(G)Bless the (C)Lord O my soul\nO my (D)soul\n(G) (C) (D)\nWorship His (G)holy name\nSing like (Em)never before\nO my soul\nIll worship Your holy name";
    const dividedBy2 = applyDividers(withChords, 2);
    const dividedBy3 = applyDividers(dividedBy2, 3);
    // Chords and the instrumental line survive, unmangled, at the new grouping.
    expect(dividedBy3).toBe(
      "[Verse 1]\n(G)Bless the (C)Lord O my soul\nO my (D)soul\n(G) (C) (D)\nWorship His (G)holy name\n---\nSing like (Em)never before\nO my soul\nIll worship Your holy name",
    );
  });

  it("keeps a real stanza break as an early group boundary", () => {
    const withBreak = "one\ntwo\n\nthree";
    expect(applyDividers(withBreak, 3)).toBe("one\ntwo\n---\nthree");
  });

  // A pasted Ultimate Guitar / WorshipTogether sheet arrived as one
  // continuous, undivided block — linesPer was silently ignored for paste
  // even though a search-imported song already respected it.
  it("divides a pasted Ultimate Guitar sheet by linesPer", () => {
    const ug = [
      "C",
      "May my prayer like incense rise before You",
      "    Am",
      "The lifting of my hands a sacrifice",
      "F",
      "Oh Lord Jesus turn Your eyes upon me",
      "   Dm                           G",
      "For I know there is mercy in Your sight",
    ].join("\n");
    const folded = applyDividers(normaliseChordSheet(ug), 2);
    expect(folded).toBe(
      "(C)May my prayer like incense rise before You\nThe (Am)lifting of my hands a sacrifice\n---\n(F)Oh Lord Jesus turn Your eyes upon me\nFor (Dm)I know there is mercy in (G)Your sight",
    );
  });

  it("divides a pasted WorshipTogether stream by linesPer", () => {
    const wt = ["Verse 1", "  ", "The ", "G ", "splendor of the ", "D ", "King"].join("\n");
    const folded = applyDividers(normaliseChordSheet(wt), 1);
    expect(folded).toBe("[Verse 1]\nThe (G)splendor of the (D)King");
  });
});

describe("dividePasted", () => {
  const four = "One\nTwo\nThree\nFour";
  it("divides plain pasted lyrics by Lines per slide", () => {
    expect(dividePasted(four, 1)).toBe("One\n---\nTwo\n---\nThree\n---\nFour");
    expect(dividePasted(four, 2)).toBe("One\nTwo\n---\nThree\nFour");
    expect(dividePasted(four, 4)).toBe(four);
  });
  it("leaves a single line to the browser's own paste", () => {
    expect(dividePasted("Amazing grace", 2)).toBe(null);
    expect(dividePasted("Amazing grace\n", 2)).toBe(null);
  });
  it("keeps pasted text that already has its own slide breaks", () => {
    expect(dividePasted("One\nTwo\nThree\n---\nFour", 1)).toBe(null);
  });
  it("divides inside sections and ends a slide at a blank line", () => {
    expect(dividePasted("[Verse 1]\nOne\nTwo\nThree\n\n[Chorus]\nFour", 2)).toBe(
      "[Verse 1]\nOne\nTwo\n---\nThree\n---\n[Chorus]\nFour",
    );
  });
  it("keeps the line breaks around the paste, so it doesn't join the text beside it", () => {
    expect(dividePasted("\nOne\nTwo\nThree\n", 2)).toBe("\nOne\nTwo\n---\nThree\n");
    expect(dividePasted("One\r\nTwo\r\nThree", 2)).toBe("One\nTwo\n---\nThree");
  });
  it("divides lines pasted into the table the same way", () => {
    expect(dividePastedLines(["One", "Two", "Three"], 1)).toEqual([
      "One",
      "---",
      "Two",
      "---",
      "Three",
    ]);
    expect(dividePastedLines(["One", "---", "Two"], 1)).toEqual(["One", "---", "Two"]);
  });
});
