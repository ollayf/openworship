import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { allTranslationGroups, keylessTranslationGroups } from "@/lib/bible";
import { loadYvNames } from "@/lib/youversion";
import { VersionPicker } from "@/components/VersionPicker";

let host: HTMLDivElement;
let root: Root;
beforeAll(() => loadYvNames());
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

function Picker({
  value,
  keyless,
  recent,
  onPick,
}: {
  value: string;
  keyless: boolean;
  recent?: string[];
  onPick: (code: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const groups = allTranslationGroups();
  return (
    <VersionPicker
      label="Version"
      value={value}
      open={open}
      setOpen={setOpen}
      onPick={onPick}
      groups={keyless ? keylessTranslationGroups(groups) : groups}
      recent={recent}
    />
  );
}

const offered = () =>
  [...host.querySelectorAll<HTMLElement>("button[data-active]")].map(
    (b) => b.querySelector("span")?.textContent ?? "",
  );

function search(text: string) {
  const input = host.querySelector<HTMLInputElement>("input")!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setValue.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return input;
}

const pressEnter = (input: HTMLInputElement) =>
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });

describe("VersionPicker", () => {
  it("still names an Item's YouVersion version when only versions that need no key are offered", () => {
    act(() => root.render(<Picker value="yv:111" keyless recent={["ESV"]} onPick={() => {}} />));
    expect(host.querySelector(".pill")?.textContent).toBe("NIV");
    expect(offered()).toHaveLength(30);
    expect(offered()).not.toContain("NIV");
    expect(offered().slice(0, 2)).toEqual(["ESV", "NLT"]);

    search("niv");
    expect(offered()).toEqual([]);
    expect(host.textContent).toContain("No versions match");
  });

  it("offers NIV when every version is offered", () => {
    act(() => root.render(<Picker value="yv:111" keyless={false} onPick={() => {}} />));
    expect(offered()[0]).toBe("NIV");
  });

  it("picks the version whose abbreviation was typed when Enter is pressed", () => {
    for (const keyless of [true, false]) {
      const onPick = vi.fn();
      act(() =>
        root.render(<Picker key={String(keyless)} value="ESV" keyless={keyless} onPick={onPick} />),
      );
      pressEnter(search("kjv"));
      expect(onPick).toHaveBeenCalledWith("KJV");
    }
  });
});
