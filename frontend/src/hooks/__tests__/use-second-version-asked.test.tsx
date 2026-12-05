import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { db, resetDb } from "@/test/db-utils";
import { useLibrary } from "@/lib/store";
import { useScriptureVersions } from "@/hooks/use-scripture-versions";
import { useSecondVersionAsked } from "@/hooks/use-second-version-asked";
import { makeSet } from "@/test/fixtures";
import { serverHasYouversion } from "@/test/server-config";

type Seen = {
  twoVersions: boolean;
  second: string;
  pickerOpen: boolean;
  setTwoVersions: (on: boolean) => void;
  setSecond: (code: string) => void;
  setSettingsOpen: (open: boolean) => void;
  setPickerOpen: (open: boolean) => void;
};

let seen: Seen;

function Editor({ setId }: { setId: string }) {
  const scripture = useScriptureVersions({ setId, kind: "scripture" });
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  useSecondVersionAsked({
    settingsOpen,
    pickerOpen,
    setPickerOpen,
    twoVersions: scripture.twoVersions,
    second: scripture.translation2,
    busy: scripture.busy,
    switchOff: () => scripture.setTwoVersions(false),
  });
  seen = {
    twoVersions: scripture.twoVersions,
    second: scripture.translation2,
    pickerOpen,
    setTwoVersions: scripture.setTwoVersions,
    setSecond: scripture.setTranslation2,
    setSettingsOpen,
    setPickerOpen,
  };
  return null;
}

let root: Root;
let host: HTMLDivElement;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await resetDb();
  serverHasYouversion(true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function openEditor() {
  const set = makeSet({ kind: "scripture", slides: [] });
  await db.sets.put(set);
  await useLibrary.getState().loadFromDb();
  await act(async () => root.render(<Editor setId={set.id} />));
  return set;
}

describe("Two versions with no second version", () => {
  it("asks for the second version when Settings closes, and switches off if none is chosen", async () => {
    await openEditor();
    await act(async () => seen.setTwoVersions(true));
    expect(seen.twoVersions).toBe(true);
    expect(seen.second).toBe("");

    await act(async () => seen.setSettingsOpen(false));
    expect(seen.pickerOpen).toBe(true);
    expect(seen.twoVersions).toBe(true);

    await act(async () => seen.setPickerOpen(false));
    expect(seen.twoVersions).toBe(false);
  });

  it("stays on once a second version is chosen", async () => {
    await openEditor();
    await act(async () => seen.setTwoVersions(true));
    await act(async () => seen.setSettingsOpen(false));
    await act(async () => {
      seen.setSecond("yv:59");
      seen.setPickerOpen(false);
    });
    expect(seen.twoVersions).toBe(true);
    expect(seen.second).toBe("yv:59");
  });
});
