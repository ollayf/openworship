import { beforeEach, describe, expect, it } from "vitest";
import {
  BACKGROUND_KEY,
  DEFAULT_BACKGROUND,
  parseBackground,
  readLocalBackground,
} from "@/lib/background";

beforeEach(() => {
  localStorage.clear();
});

describe("parseBackground", () => {
  it("keeps what it knows and drops the rest", () => {
    expect(
      parseBackground({ bg: "white", bgDim: 55, bgImage: "https://x/y.jpg", aspect: "4:3", z: 1 }),
    ).toEqual({ bg: "white", bgDim: 55, bgImage: "https://x/y.jpg", aspect: "4:3" });
  });

  it("clamps dim and ignores an unknown shape", () => {
    expect(parseBackground({ bg: "black", bgDim: 300, aspect: "5:4" })).toEqual({
      bg: "black",
      bgDim: 90,
    });
  });

  it("is null for nothing stored", () => {
    expect(parseBackground(null)).toBeNull();
    expect(parseBackground("black")).toBeNull();
  });
});

describe("readLocalBackground", () => {
  it("carries the song template's old White over before one is saved", () => {
    expect(readLocalBackground({ bg: "white" })).toEqual({ ...DEFAULT_BACKGROUND, bg: "white" });
    expect(readLocalBackground()).toEqual(DEFAULT_BACKGROUND);
  });

  it("prefers the saved one", () => {
    localStorage.setItem(BACKGROUND_KEY, JSON.stringify({ bg: "black", bgDim: 20 }));
    expect(readLocalBackground({ bg: "white" })).toEqual({ bg: "black", bgDim: 20 });
  });
});
