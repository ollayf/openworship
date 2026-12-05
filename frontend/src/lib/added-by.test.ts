import { describe, expect, it } from "vitest";
import { addedByLabel } from "./added-by";

describe("addedByLabel", () => {
  it("says you on the viewer's own Item or Set", () => {
    expect(addedByLabel({ addedById: "ben", addedBy: "Ben Member" }, "ben")).toBe("you");
  });
  it("names the Member who added it to everyone else", () => {
    expect(addedByLabel({ addedById: "ada", addedBy: "Ada Operator" }, "ben")).toBe("Ada Operator");
    expect(addedByLabel({ addedById: "ada", addedBy: "ada@example.test" }, "ben")).toBe(
      "ada@example.test",
    );
  });
  it("never shows the viewer's own email on someone else's Item", () => {
    expect(addedByLabel({ addedById: "ada", addedBy: "ada@example.test" }, "ben")).not.toContain(
      "ben",
    );
  });
  it("says you on something just made here, before the server has answered", () => {
    expect(addedByLabel({}, "ben")).toBe("you");
  });
  it("says someone when the person who added it has deleted their account", () => {
    expect(addedByLabel({ addedById: null, addedBy: null }, "ben")).toBe("someone");
  });
});
