import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

const nav = vi.hoisted(() => ({ to: [] as unknown[] }));

vi.mock("@tanstack/react-router", () => ({
  Link: forwardRef<HTMLAnchorElement, { to?: string; children?: ReactNode; className?: string }>(
    ({ to, children, className, ...rest }, ref) => (
      <a ref={ref} href={to} className={className} {...rest}>
        {children}
      </a>
    ),
  ),
  Navigate: () => null,
  useNavigate: () => (o: unknown) => nav.to.push(o),
  useRouter: () => ({ history: { back: vi.fn() } }),
}));
vi.mock("@/lib/authStore", async (real) => ({
  ...(await real<typeof import("@/lib/authStore")>()),
  useIsSignedIn: () => true,
}));
vi.mock("@/hooks/use-native-app", () => ({ useNativeApp: () => null }));
vi.mock("@/hooks/use-phone-layout", () => ({ usePhoneLayout: () => true }));

import { PhonePresent } from "@/components/phone/PhonePresent";
import { useLibrary } from "@/lib/store";
import { useControl } from "@/lib/live-control";
import { useRemote } from "@/lib/remote-client";

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name) ?? null;
const menu = () => document.querySelector('button[aria-label="Menu"]') as HTMLButtonElement | null;
const back = () => document.querySelector('a[aria-label="Back"]');

describe("the Remote's menu", () => {
  let host: HTMLDivElement;
  let root: Root;
  let stop: ReturnType<typeof vi.fn<() => void>>;

  const show = async (role: "control" | "ask" | "watch" | "lost") => {
    await act(async () => {
      useControl.setState({
        gatheringId: "g1",
        slot: "phone",
        role,
        liveId: "live1",
        projectionUrl: "http://x.test/projection/P1",
        sheetUrl: "http://x.test/sheet/S1",
        joinUrl: "http://x.test/live/J1",
        held: ["computer", "phone"],
        screens: 1,
      });
      useRemote.setState({ status: "connected", gatheringId: "g1", target: "g1", stop });
    });
    await act(async () => root.render(<PhonePresent />));
    await act(async () => {});
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("IntersectionObserver", Watcher);
    vi.stubGlobal("ResizeObserver", Watcher);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    Element.prototype.scrollTo = () => {};
    Element.prototype.scrollIntoView = () => {};
    nav.to = [];
    stop = vi.fn<() => void>();
    useLibrary.setState({
      libraryLoaded: true,
      sets: {
        s1: { id: "s1", name: "Song", kind: "song", slides: [], createdAt: 0, updatedAt: 0 },
      },
      gatherings: {
        g1: {
          id: "g1",
          name: "Sunday",
          setIds: ["s1"],
          is_live: true,
          live_started_at: null,
          createdAt: 0,
          updatedAt: 0,
        },
      },
      gatheringOrder: ["g1"],
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("takes the Back arrow's place and lists Screen, Sheet and Home", async () => {
    await show("control");
    expect(back()).toBeNull();
    expect(menu()).not.toBeNull();
    expect(button("End session")).not.toBeNull();
    await act(async () => menu()!.click());
    expect(button("Screen")).not.toBeNull();
    expect(button("Sheet")).not.toBeNull();
    expect(button("Home")).not.toBeNull();
    expect(button("Remote")).toBeNull();
  });

  it("Screen and Sheet give up control first, then switch in place", async () => {
    await show("control");
    await act(async () => menu()!.click());
    await act(async () => button("Sheet")!.click());
    expect(stop).toHaveBeenCalledTimes(1);
    expect(nav.to).toEqual([{ href: "/sheet/S1", replace: true }]);
  });

  it("Home keeps the Remote running", async () => {
    await show("control");
    await act(async () => menu()!.click());
    await act(async () => button("Home")!.click());
    expect(stop).not.toHaveBeenCalled();
    expect(nav.to).toEqual([{ href: "/", replace: true }]);
  });

  it.each(["ask", "watch", "lost"] as const)(
    "is there while %s too, beside Disconnect",
    async (role) => {
      await show(role);
      expect(back()).toBeNull();
      expect(menu()).not.toBeNull();
      expect(button("Disconnect")).not.toBeNull();
    },
  );
});
