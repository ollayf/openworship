import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ExportGatheringButton } from "@/components/ExportGatheringButton";
import { useLibrary } from "@/lib/store";
import { makeGathering, makeSet } from "@/test/fixtures";

describe("words people see and hear", () => {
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

  it("names an Item's export and a Set's export with CONTEXT.md's words", () => {
    const item = makeSet();
    const set = makeGathering({ setIds: [item.id] });
    useLibrary.setState({ sets: { [item.id]: item }, gatherings: { [set.id]: set } });
    act(() =>
      root.render(
        <>
          <ExportGatheringButton setId={item.id} />
          <ExportGatheringButton gatheringId={set.id} />
        </>,
      ),
    );
    const labels = [...host.querySelectorAll("button")].map((b) => [
      b.getAttribute("aria-label"),
      b.getAttribute("title"),
    ]);
    expect(labels).toEqual([
      ["Export item", "Export item"],
      ["Export set", "Export set"],
    ]);
  });

  it("gives every page a tab title without the old word", async () => {
    const { Route } = await import("@/routes/__root");
    const head = Route.options.head?.({} as never) as { meta: { title?: string }[] };
    const title = head.meta.find((m) => m.title)?.title ?? "";
    expect(title).not.toMatch(/gathering/i);
    expect(title).toContain("OpenWorship");
  });
});
