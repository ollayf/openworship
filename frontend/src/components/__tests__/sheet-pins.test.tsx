import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PhoneViewer } from "@/components/PhoneViewer";
import type { PhoneSet } from "@/lib/phone-viewer";

const SONG: PhoneSet = {
  id: "song-1",
  title: "Grace",
  type: "song",
  chords: { key: "G", display: "letters" },
  slides: [
    { id: "v1", kind: "lyric", section: "Verse 1", lines: ["(G)Amazing grace"] },
    { id: "c1", kind: "lyric", section: "Chorus", lines: ["(C)My chains are gone"] },
    { id: "c2", kind: "lyric", section: "Chorus", lines: ["(D)I've been set free"] },
    { id: "b1", kind: "lyric", section: "Bridge", lines: ["(Em)My God my Saviour"] },
  ],
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
});

function render(pins = true, liveSlideId: string | null = null) {
  act(() =>
    root.render(
      <PhoneViewer
        sets={[SONG]}
        activeId="song-1"
        liveSlideId={liveSlideId}
        pins={pins}
        embedded
      />,
    ),
  );
}

const pinButton = (label: string) =>
  host.querySelector(`button[aria-label="Pin ${label}"]`) as HTMLButtonElement;
const panels = () =>
  [...host.querySelectorAll("section[aria-label^='Pinned ']")].map((s) =>
    s.getAttribute("aria-label"),
  );
const panel = (label: string) =>
  host.querySelector(`section[aria-label="Pinned ${label}"]`) as HTMLElement;
const click = (el: Element) => act(() => (el as HTMLElement).click());

function chords(on: boolean) {
  click(host.querySelector('button[aria-label="Settings"]')!);
  const toggle = host.querySelector('[role="switch"][aria-label="Show chords"]')!;
  if ((toggle.getAttribute("aria-checked") === "true") !== on) click(toggle);
  click(host.querySelector('button[aria-label="Settings"]')!);
}

describe("pins on the Sheet page", () => {
  it("nothing is pinned at first and the sheet has no pinned area", () => {
    render();
    expect(panels()).toEqual([]);
    expect(pinButton("Chorus").getAttribute("aria-pressed")).toBe("false");
  });

  it("pins two sections and a third replaces the one pinned first", () => {
    render();
    click(pinButton("Chorus"));
    click(pinButton("Bridge"));
    expect(panels()).toEqual(["Pinned Chorus", "Pinned Bridge"]);
    expect(pinButton("Chorus").getAttribute("aria-pressed")).toBe("true");
    click(pinButton("Verse 1"));
    expect(panels()).toEqual(["Pinned Bridge", "Pinned Verse 1"]);
    expect(pinButton("Chorus").getAttribute("aria-pressed")).toBe("false");
  });

  it("unpins from the panel and from the label", () => {
    render();
    click(pinButton("Chorus"));
    click(pinButton("Bridge"));
    click(panel("Chorus").querySelector('button[aria-label="Unpin Chorus"]')!);
    expect(panels()).toEqual(["Pinned Bridge"]);
    click(pinButton("Bridge"));
    expect(panels()).toEqual([]);
  });

  it("a panel shows the whole section with its chords, in step with the sheet", () => {
    render();
    chords(true);
    click(pinButton("Chorus"));
    const text = () => (panel("Chorus").textContent ?? "").replace(/\s+/g, " ");
    expect(text()).toContain("My chains are gone");
    expect(text()).toContain("been set free");
    expect(text()).toContain("C");
    const numbers = [...host.querySelectorAll("button")].find((b) => b.textContent === "numbers")!;
    click(numbers);
    expect(text()).toContain("4");
    expect(text()).not.toMatch(/\bC\b/);
  });

  it("a panel follows the sheet when chords are hidden and shown again", () => {
    render();
    click(pinButton("Bridge"));
    chords(false);
    expect(panel("Bridge").textContent).toBe("BridgeMy God my Saviour");
    chords(true);
    expect(panel("Bridge").textContent).toContain("Em");
  });

  it("remembers each song's pins in this browser", () => {
    render();
    click(pinButton("Chorus"));
    act(() => root.unmount());
    root = createRoot(host);
    render();
    expect(panels()).toEqual(["Pinned Chorus"]);
  });

  it("the live mark stays on the sheet, never on a panel", () => {
    render(true, "c1");
    click(pinButton("Chorus"));
    expect(panel("Chorus").querySelector('[data-live="true"]')).toBeNull();
    expect(host.querySelectorAll('[data-live="true"]')).toHaveLength(1);
  });

  it("has no pins where the Sheet page is not", () => {
    render(false);
    expect(host.querySelector("button[aria-label^='Pin ']")).toBeNull();
  });
});
