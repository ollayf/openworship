import { describe, expect, it } from "vitest";
import { restoreNote, TRASH_DAYS } from "@/lib/trash";

describe("restoreNote", () => {
  it("says how long Recently deleted keeps one thing", () => {
    expect(restoreNote()).toBe(`You can restore it from Recently deleted for ${TRASH_DAYS} days.`);
  });

  it("speaks of several things as them", () => {
    expect(restoreNote(3)).toBe(
      `You can restore them from Recently deleted for ${TRASH_DAYS} days.`,
    );
  });
});
