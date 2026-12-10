import { beforeEach, describe, expect, it } from "vitest";
import {
  NO_CHORDS_NOTICE_KEY,
  dismissNoChordsNotice,
  noChordsNoticeDismissed,
} from "@/lib/no-chords-notice";

describe("the no-chords notice", () => {
  beforeEach(() => localStorage.clear());
  it("shows until Don't show again, and stays hidden on this device", () => {
    expect(noChordsNoticeDismissed()).toBe(false);
    dismissNoChordsNotice();
    expect(noChordsNoticeDismissed()).toBe(true);
    expect(localStorage.getItem(NO_CHORDS_NOTICE_KEY)).toBe("1");
  });
});
