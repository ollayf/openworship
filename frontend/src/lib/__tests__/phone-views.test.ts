import { describe, expect, it } from "vitest";
import { codeOf, viewEntries, type ViewCodes } from "../phone-views";

const codes: ViewCodes = { projection: "P1", sheet: "S1", join: "J1" };
const list = (
  on: Parameters<typeof viewEntries>[0]["on"],
  signedIn: boolean,
  mayControl: boolean | null,
) => viewEntries({ on, codes, signedIn, mayControl }).map((e) => `${e.label} ${e.href}`);

describe("the views a phone switches between", () => {
  it("lists the views the person is not on, Remote first, then Screen, then Sheet", () => {
    expect(list("sheet", true, true)).toEqual(["Remote /live/J1", "Screen /projection/P1"]);
    expect(list("screen", true, true)).toEqual(["Remote /live/J1", "Sheet /sheet/S1", "Home /"]);
    expect(list("remote", true, true)).toEqual([
      "Screen /projection/P1",
      "Sheet /sheet/S1",
      "Home /",
    ]);
  });

  it("signed out, Remote leads through sign-in to the Remote for that Set", () => {
    expect(list("sheet", false, null)).toEqual([
      "Remote /login?next=%2Flive%2FJ1",
      "Screen /projection/P1",
    ]);
    expect(list("screen", false, null)).toEqual([
      "Remote /login?next=%2Flive%2FJ1",
      "Sheet /sheet/S1",
    ]);
  });

  it("signed in and not allowed to present the Set, there is no Remote", () => {
    expect(list("sheet", true, false)).toEqual(["Screen /projection/P1"]);
    expect(list("screen", true, false)).toEqual(["Sheet /sheet/S1", "Home /"]);
  });

  it("signed in, Remote waits until the server says who may present", () => {
    expect(list("sheet", true, null)).toEqual(["Screen /projection/P1"]);
  });

  it("offers only Home without the session's codes", () => {
    const none = (on: "remote" | "screen" | "sheet", signedIn: boolean) =>
      viewEntries({ on, codes: null, signedIn, mayControl: true }).map((e) => e.label);
    expect(none("remote", true)).toEqual(["Home"]);
    expect(none("screen", false)).toEqual([]);
    expect(none("sheet", true)).toEqual([]);
  });
});

describe("a link's code", () => {
  it("is the last part of its address", () => {
    expect(codeOf("https://x.test/projection/aB-9_z")).toBe("aB-9_z");
    expect(codeOf("http://localhost:5341/sheet/q")).toBe("q");
    expect(codeOf(null)).toBeNull();
    expect(codeOf("")).toBeNull();
  });
});
