import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { isViewerPath } from "@/lib/share-origin";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("addresses from before the Sheet and Projection links", () => {
  it("an old Follower address and an old Set link say the link has ended", async () => {
    for (const load of [() => import("@/routes/follow.$code"), () => import("@/routes/g.$token")]) {
      const { Route } = await load();
      const Page = Route.options.component as ComponentType;
      act(() => root.render(<Page />));
      expect(host.textContent).toBe("This link has ended.");
    }
  });

  it("an old Screen address leads to the Projection page", async () => {
    const { Route } = await import("@/routes/screen.$code");
    let thrown: unknown;
    try {
      Route.options.beforeLoad?.({ params: { code: "aBc-9" } } as never);
    } catch (e) {
      thrown = e;
    }
    const options = (thrown as { options: { to: string; params: { code: string } } }).options;
    expect(options.to).toBe("/projection/$code");
    expect(options.params).toEqual({ code: "aBc-9" });
  });

  it("the Sheet and Projection pages are pages for viewers, not the app", () => {
    for (const path of ["/sheet/abc", "/projection/abc", "/screen/abc", "/follow/abc", "/g/abc"]) {
      expect(isViewerPath(path)).toBe(true);
    }
    expect(isViewerPath("/present")).toBe(false);
  });
});
