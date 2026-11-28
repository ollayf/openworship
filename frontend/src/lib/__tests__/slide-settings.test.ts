import { describe, expect, it } from "vitest";
import { parseFadeMs, parseTemplate, sameTemplate } from "@/lib/slide-settings";

describe("parseTemplate / parseFadeMs", () => {
  it("keeps what it knows and drops the rest", () => {
    expect(parseTemplate({ fontScale: 1.4, textCase: "upper", align: "sideways", z: 1 })).toEqual({
      fontScale: 1.4,
      textCase: "upper",
    });
    expect(parseTemplate(null)).toBeNull();
    expect(parseTemplate([1])).toBeNull();
  });

  it("reads a fade time, never negative", () => {
    expect(parseFadeMs(450)).toBe(450);
    expect(parseFadeMs(-5)).toBe(0);
    expect(parseFadeMs(null)).toBeNull();
    expect(parseFadeMs("300")).toBeNull();
  });

  it("compares templates by their known fields only", () => {
    expect(sameTemplate({ fontScale: 1 }, { fontScale: 1, extra: 2 } as never)).toBe(true);
    expect(sameTemplate({ fontScale: 1 }, { fontScale: 1.2 })).toBe(false);
  });
});
