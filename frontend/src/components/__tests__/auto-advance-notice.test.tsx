import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AutoAdvanceStepper } from "@/components/MediaTemplateEditor";
import { useLibrary } from "@/lib/store";
import { makeSet } from "@/test/fixtures";

describe("AutoAdvanceStepper notice", () => {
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

  it("says the videos are set to autoplay", () => {
    const item = makeSet({
      kind: "media",
      slides: [
        { id: "v", kind: "video", videoSource: "url", videoUrl: "https://example.test/v.mp4" },
      ],
    });
    useLibrary.setState({
      sets: { [item.id]: item },
      updateSet: (id, patch) =>
        useLibrary.setState((s) => ({ sets: { ...s.sets, [id]: { ...s.sets[id], ...patch } } })),
    });
    act(() => root.render(<AutoAdvanceStepper setId={item.id} />));
    const longer = host.querySelector<HTMLButtonElement>('[aria-label="Longer auto advance"]');
    act(() => longer!.click());
    const text = document.body.textContent ?? "";
    expect(text).toContain("Videos set to autoplay");
    expect(text).toContain("is now set to autoplay");
    expect(text).toContain("after the delay you set.");
    expect(text).not.toMatch(/item to autoplay|you item/);
  });
});
