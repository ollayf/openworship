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
    useSearch: () => ({ gathering: "g1" }),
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

import { Route } from "@/routes/present";
import { useLibrary } from "@/lib/store";

const NOTE =
  "Not saved without an account. Your work is gone when you close or reload this page, or sign in later. Sign in first to keep it.";

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe("Present tells a visitor their work is not saved", () => {
  let host: HTMLDivElement;
  let root: Root;
  const Present = (Route as unknown as { component: ComponentType }).component;

  const show = async () => {
    await act(async () => root.render(<Present />));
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

  it("shows the note at the foot of the sidebar, where New makes Items and Sets", async () => {
    await show();
    const p = note();
    expect(p).not.toBeNull();
    expect(p!.className.split(" ")).toEqual(
      expect.arrayContaining(["mono", "uppercase", "text-xs", "text-foreground"]),
    );
    expect(p!.className).not.toMatch(/text-\[10px\]|text-foreground\//);
    expect(p!.parentElement?.tagName).toBe("ASIDE");
    expect(
      p!.parentElement?.querySelector('input[placeholder="Search for an item"]'),
    ).not.toBeNull();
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
});
