import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

const signedIn = vi.hoisted(() => ({ value: false }));
const native = vi.hoisted(() => ({ value: null as "ios" | "android" | null }));
const phone = vi.hoisted(() => ({ value: false }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: object) => ({
    ...opts,
    useParams: () => ({ setId: "s1" }),
    useSearch: () => ({}),
  }),
  Link: forwardRef<HTMLAnchorElement, { to?: string; children?: ReactNode; className?: string }>(
    ({ to, children, className, ...rest }, ref) => (
      <a ref={ref} href={to} className={className} {...rest}>
        {children}
      </a>
    ),
  ),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ history: { back: vi.fn() } }),
  useBlocker: () => {},
}));
vi.mock("@/lib/authStore", async (real) => ({
  ...(await real<typeof import("@/lib/authStore")>()),
  useIsSignedIn: () => signedIn.value,
}));
vi.mock("@/hooks/use-native-app", () => ({ useNativeApp: () => native.value }));
vi.mock("@/hooks/use-phone-layout", () => ({ usePhoneLayout: () => phone.value }));

import { Route } from "@/routes/set.$setId";
import { useLibrary } from "@/lib/store";
import { useAuthStore } from "@/lib/authStore";

const NOTE =
  "Not saved without an account. Your work is gone when you close or reload this page, or sign in later. Sign in first to keep it.";

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe("the Item editor tells a visitor their work is not saved", () => {
  let host: HTMLDivElement;
  let root: Root;
  const Editor = (Route as unknown as { component: ComponentType }).component;

  const show = async () => {
    await act(async () => root.render(<Editor />));
    await act(async () => {});
  };
  const note = () =>
    [...document.querySelectorAll("p")].find((p) => p.textContent === NOTE) ?? null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("IntersectionObserver", Watcher);
    vi.stubGlobal("ResizeObserver", Watcher);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    signedIn.value = false;
    native.value = null;
    phone.value = false;
    useLibrary.setState((s) => ({
      libraryLoaded: true,
      sets: {
        ...s.sets,
        s1: { ...(s.sets?.s1 ?? {}), id: "s1", name: "New Song", kind: "song", slides: [] },
      },
    }));
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("shows the note under the editor's header row in a browser", async () => {
    await show();
    const p = note();
    expect(p).not.toBeNull();
    expect(p!.className.split(" ")).toEqual(
      expect.arrayContaining(["mono", "uppercase", "text-xs", "text-foreground"]),
    );
    expect(p!.className).not.toMatch(/text-\[10px\]|text-foreground\//);
    expect(p!.previousElementSibling?.tagName).toBe("HEADER");
    expect(p!.previousElementSibling?.querySelector('[aria-label="Back"]')).not.toBeNull();
  });

  it("says nothing about saving to a signed-in person or in the app", async () => {
    signedIn.value = true;
    await show();
    expect(note()).toBeNull();
    signedIn.value = false;
    native.value = "ios";
    await show();
    expect(note()).toBeNull();
  });

  it("locks scripture Import for a visitor and says why, sending nothing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    useLibrary.setState((s) => ({
      sets: { ...s.sets, s1: { ...s.sets.s1, name: "New Scripture", kind: "scripture" } },
    }));
    await show();
    const importBtn = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Import",
    )!;
    expect(importBtn.disabled).toBe(true);
    const why = [...document.querySelectorAll("p")].find(
      (p) => p.textContent === "Importing scripture requires an account.",
    );
    expect(why).toBeTruthy();
    expect(why!.className.split(" ")).toEqual(
      expect.arrayContaining(["mono", "uppercase", "text-xs", "text-foreground"]),
    );
    expect(document.body.textContent).not.toContain("Import a passage above");
    expect(document.body.textContent).toContain(
      "Add a manual verse, an image or a point to build a message.",
    );
    const input = document.querySelector<HTMLInputElement>('input[placeholder^="e.g. John 3"]')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "John 3:16");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(importBtn.disabled).toBe(true);
    const scriptureCalls = fetchSpy.mock.calls.filter(([u]) => String(u).includes("/scripture/"));
    expect(scriptureCalls.filter(([u]) => !String(u).endsWith("/scripture/versions"))).toEqual([]);
  });

  it("lets a signed-in person import scripture", async () => {
    signedIn.value = true;
    useLibrary.setState((s) => ({
      sets: { ...s.sets, s1: { ...s.sets.s1, name: "New Scripture", kind: "scripture" } },
    }));
    await show();
    expect(document.body.textContent).not.toContain("Importing scripture requires an account.");
    expect(document.body.textContent).toContain(
      "Import a passage above, or add an image or a point to build a message.",
    );
  });

  it("explains Item not found to a visitor: made without an account, gone after a reload", async () => {
    useLibrary.setState({ libraryLoaded: true, sets: {} });
    useAuthStore.setState({ isLoading: false });
    await show();
    expect(document.body.textContent).toContain("Item not found.");
    expect(document.body.textContent).toContain(
      "Items made without an account are not saved, and are gone after a reload or in another tab.",
    );
    signedIn.value = true;
    await show();
    expect(document.body.textContent).not.toContain("Items made without an account");
  });
});
