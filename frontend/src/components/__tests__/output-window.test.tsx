import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: object) => opts,
}));

import { Route } from "@/routes/output";
import { useLibrary, useLive } from "@/lib/store";
import { STAGE_SETS_CHANNEL } from "@/lib/stage-sets";
import type { Set as PhytoSet } from "@/lib/types";

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const song = (id: string, line: string) =>
  ({
    id,
    name: `Song ${id}`,
    kind: "song",
    slides: [{ id: "s1", kind: "lyric", lines: [line] }],
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as PhytoSet;

const screenText = (host: HTMLElement) => {
  const front = [...host.querySelectorAll<HTMLElement>(".isolate > div")].find(
    (l) => l.style.opacity === "1",
  );
  return front?.textContent ?? "";
};

describe("the Output window", () => {
  let host: HTMLDivElement;
  let root: Root;
  let present: BroadcastChannel;
  let asked: number;
  const Output = (Route as unknown as { component: ComponentType }).component;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("ResizeObserver", Watcher);
    asked = 0;
    present = new BroadcastChannel(STAGE_SETS_CHANNEL);
    present.onmessage = (e) => {
      if (e.data?.kind === "ask") asked += 1;
    };
    useLibrary.setState({ sets: { a: song("a", "Old song words") }, gatherings: {}, fadeMs: 0 });
    useLive.setState({ setId: "a", slideId: "s1", blackout: false });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    present.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)));

  it("lacking the live Item, asks Present for it and shows it when it comes", async () => {
    await act(async () => root.render(<Output />));
    await settle();
    expect(screenText(host)).toContain("Old song words");
    asked = 0;
    await act(async () => useLive.setState({ setId: "b", slideId: "s1" }));
    await settle();
    expect(asked).toBeGreaterThan(0);
    present.postMessage({ kind: "sets", sets: { b: song("b", "New song words") }, gatherings: {} });
    await settle();
    expect(screenText(host)).toContain("New song words");
  });

  it("does not keep showing the old Slide once it knows another one is live", async () => {
    await act(async () => root.render(<Output />));
    await settle();
    await act(async () => useLive.setState({ setId: "b", slideId: "s1" }));
    await act(async () => new Promise((r) => setTimeout(r, 1200)));
    expect(host.textContent).not.toContain("Old song words");
  });
});
