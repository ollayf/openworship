import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

const signedIn = vi.hoisted(() => ({ value: false }));
const native = vi.hoisted(() => ({ value: null as "ios" | "android" | null }));
const phone = vi.hoisted(() => ({ value: false }));

vi.mock("@tanstack/react-router", () => ({
  Link: forwardRef<HTMLAnchorElement, { to?: string; children?: ReactNode; className?: string }>(
    ({ to, children, className }, ref) => (
      <a ref={ref} href={to} className={className}>
        {children}
      </a>
    ),
  ),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/lib/authStore", async (real) => ({
  ...(await real<typeof import("@/lib/authStore")>()),
  useIsSignedIn: () => signedIn.value,
}));
vi.mock("@/hooks/use-native-app", () => ({ useNativeApp: () => native.value }));
vi.mock("@/hooks/use-phone-layout", () => ({ usePhoneLayout: () => phone.value }));
vi.mock("@/hooks/use-image-ready", () => ({ useImageReady: () => "instant" }));

import { FirstTimeLanding } from "@/components/FirstTimeLanding";

const NOTE =
  "Not saved without an account. Your work is gone when you close or reload this page, or sign in later. Sign in first to keep it.";

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe("the first-time landing tells a visitor their work is not saved", () => {
  let host: HTMLDivElement;
  let root: Root;

  const show = async (over: { isEmpty?: boolean; signInOnly?: boolean } = {}) => {
    await act(async () =>
      root.render(
        <FirstTimeLanding
          onNewGathering={() => {}}
          onNewSet={() => {}}
          isSignedIn={signedIn.value}
          isEmpty={over.isEmpty ?? true}
          userEmail={null}
          syncStatus="offline"
          onSignOut={() => {}}
          onSettings={() => {}}
          signInOnly={over.signInOnly}
        />,
      ),
    );
  };
  const note = () =>
    [...document.querySelectorAll("p")].find((p) => p.textContent === NOTE) ?? null;
  const newItem = () =>
    [...document.querySelectorAll("button")].find((b) => /New Item/.test(b.textContent ?? ""));

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("IntersectionObserver", Watcher);
    vi.stubGlobal("ResizeObserver", Watcher);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    signedIn.value = false;
    native.value = null;
    phone.value = false;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("shows the note right under New Item, before anything is made", async () => {
    await show();
    const p = note();
    expect(p).not.toBeNull();
    expect(p!.className.split(" ")).toEqual(
      expect.arrayContaining(["mono", "uppercase", "text-xs", "text-foreground"]),
    );
    expect(p!.className).not.toMatch(/text-\[10px\]|text-foreground\//);
    expect(newItem()).toBeTruthy();
    expect(p!.previousElementSibling?.contains(newItem()!)).toBe(true);
  });

  it("shows it on the Intro too once something is made", async () => {
    await show({ isEmpty: false });
    expect(note()).not.toBeNull();
  });

  it("says nothing about saving to a signed-in person, on the sign-in-only page, on a phone or in the app", async () => {
    signedIn.value = true;
    await show();
    expect(note()).toBeNull();
    signedIn.value = false;
    await show({ signInOnly: true });
    expect(note()).toBeNull();
    phone.value = true;
    await show();
    expect(note()).toBeNull();
    phone.value = false;
    native.value = "ios";
    await show();
    expect(note()).toBeNull();
  });

  it("no longer asks for money or links to /donate", async () => {
    await show({ isEmpty: false });
    expect(document.querySelector('a[href="/donate"]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/donate|partner with me financially/i);
  });

  it("the signed-out phone front page links to Updates, as the desktop one does", async () => {
    phone.value = true;
    await show({ isEmpty: false });
    const links = [...document.querySelectorAll("footer a, nav a")].filter((a) =>
      ["Feedback", "Updates", "Legal", "Source"].includes(a.textContent?.trim() ?? ""),
    );
    expect(links.map((a) => a.textContent?.trim())).toEqual([
      "Feedback",
      "Updates",
      "Legal",
      "Source",
    ]);
    expect(links[1].getAttribute("href")).toBe("/updates");
  });
});
