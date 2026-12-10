import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

const signedIn = vi.hoisted(() => ({ value: false }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: object) => ({
    ...opts,
    useParams: () => ({}),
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
vi.mock("@/hooks/use-native-app", () => ({ useNativeApp: () => null }));
vi.mock("@/hooks/use-phone-layout", () => ({ usePhoneLayout: () => false }));

import { Route } from "@/routes/present";
import { useLibrary } from "@/lib/store";
import { useControl } from "@/lib/live-control";
import { useNotices } from "@/lib/notice";
import { PhoneViewer } from "@/components/PhoneViewer";
import { MediaAutoAdvance } from "@/components/MediaAutoAdvance";
import { useLive } from "@/lib/store";
import type { Set as PhytoSet } from "@/lib/types";

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const body = () => document.body.textContent ?? "";
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name) ?? null;

describe("Present with one button", () => {
  let host: HTMLDivElement;
  let root: Root;
  const Present = (Route as unknown as { component: ComponentType }).component;

  const show = async () => {
    await act(async () => root.render(<Present />));
    await act(async () => {});
  };
  const as = async (patch: Partial<ReturnType<typeof useControl.getState>>) => {
    await act(async () => useControl.setState(patch));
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
    signedIn.value = false;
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
          is_live: false,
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

  it("a signed-out visitor gets the sign-in line in place of the QR code", async () => {
    await show();
    expect(body()).toContain(
      "Sign in to show this on other screens or control it from your phone.",
    );
    expect(document.querySelector('[aria-label="QR code to control from your phone"]')).toBeNull();
    expect(button("End session")).toBeNull();
    expect(button("Share")).toBeNull();
  });

  it("while controlling: the QR code to join, Share, and End session", async () => {
    signedIn.value = true;
    await show();
    await as({
      gatheringId: "g1",
      role: "control",
      slot: "computer",
      liveId: "l1",
      joinUrl: "http://x/live/abc",
    });
    const qr = document.querySelector('[aria-label="QR code to control from your phone"]');
    expect(qr?.getAttribute("data-join-url")).toBe("http://x/live/abc");
    expect(button("Share")).toBeNull();
    await as({ sheetUrl: "http://x/sheet/s", projectionUrl: "http://x/projection/p" });
    expect(button("Share")).not.toBeNull();
    expect(button("End session")).not.toBeNull();
    expect(body()).not.toContain("Offline: phones and Screens aren't updating");
  });

  it("shows the offline icon and note when the connection drops", async () => {
    signedIn.value = true;
    await show();
    await as({
      gatheringId: "g1",
      role: "control",
      liveId: "l1",
      joinUrl: "http://x/live/abc",
      online: false,
    });
    expect(body()).toContain("Offline: phones and Screens aren't updating");
    const pill = [...document.querySelectorAll('[role="status"]')].find((el) =>
      el.textContent?.includes("Offline: phones and Screens aren't updating"),
    )!;
    expect(pill.className).toContain("bg-[var(--brand-red)]");
    expect(pill.className).toContain("text-white");
    expect(pill.className).toContain("text-[13px]");
    expect(pill.className).toContain("rounded-full");
    const titleGroup = [...document.querySelectorAll("header span")].find(
      (el) => el.textContent === "Sunday",
    )!.parentElement!;
    expect(titleGroup.contains(pill)).toBe(true);
    const qr = document.querySelector('[aria-label="QR code to control from your phone"]')!;
    expect(qr.closest(".opacity-30")).not.toBeNull();
    expect(body()).toContain("Phones can't join until the connection is back");
    expect(body()).not.toContain("Scan to change slides from your phone");
  });

  it("offline, the pill is short below 1280 px and keeps the full words as its name", async () => {
    signedIn.value = true;
    await show();
    await as({
      gatheringId: "g1",
      role: "control",
      liveId: "l1",
      joinUrl: "http://x/live/abc",
      online: false,
    });
    const pill = document.querySelector('[role="status"][aria-label]')!;
    expect(pill.getAttribute("aria-label")).toBe("Offline: phones and Screens aren't updating");
    expect(pill.getAttribute("title")).toBe("Offline: phones and Screens aren't updating");
    const short = [...pill.querySelectorAll("span")].find((el) => el.textContent === "Offline")!;
    expect(short.className.split(" ")).toContain("xl:hidden");
    const full = [...pill.querySelectorAll("span")].find(
      (el) => el.textContent === "Offline: phones and Screens aren't updating",
    )!;
    expect(full.className.split(" ")).toEqual(expect.arrayContaining(["hidden", "xl:inline"]));
  });

  it("offline, End session and Output are dimmed and say why when pressed", async () => {
    signedIn.value = true;
    const open = vi.fn();
    vi.stubGlobal("open", open);
    useNotices.setState({ notices: [] });
    await show();
    await as({
      gatheringId: "g1",
      role: "control",
      liveId: "l1",
      joinUrl: "http://x/live/abc",
      online: false,
    });
    const end = document.querySelector<HTMLButtonElement>('button[aria-label="End session"]')!;
    const output = document.querySelector<HTMLButtonElement>('button[aria-label="Output"]')!;
    for (const b of [end, output]) {
      expect(b.getAttribute("aria-disabled")).toBe("true");
      expect(b.className).toContain("opacity-40");
    }
    await act(async () => end.click());
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    await act(async () => output.click());
    expect(open).not.toHaveBeenCalled();
    const said = useNotices.getState().notices.map((n) => n.text);
    expect(said).toContain(
      "The session can't end while offline. End it once the connection is back.",
    );
    expect(said).toContain(
      "Output can't open while offline. An Output window that is already open keeps working.",
    );
  });

  it("asks before taking another computer's place", async () => {
    signedIn.value = true;
    await show();
    await as({ gatheringId: "g1", role: "ask", slot: "computer", liveId: "l1", online: true });
    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("This Set is being presented from another computer.");
    expect(button("Take control")).not.toBeNull();
    expect(button("Just watch")).not.toBeNull();
  });

  it("the sidebar search says when the matching item is already in the Set", async () => {
    await show();
    const input = document.querySelector<HTMLInputElement>(
      'input[placeholder="Search for an item"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "song",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(body()).toContain("“Song” is already in this Set");
    expect(body()).not.toContain("No items in your catalogue match");
  });

  it("a computer that lost control says so, offers it back, and hides End session", async () => {
    signedIn.value = true;
    await show();
    await as({ gatheringId: "g1", role: "lost", slot: "computer", liveId: "l1" });
    expect(body()).toContain("Another computer took control");
    expect(button("Take control back")).not.toBeNull();
    expect(button("End session")).toBeNull();
  });
});

describe("the Follower view marks the current slide", () => {
  it("marks the section that holds the live slide", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const sets = [
      {
        id: "s1",
        title: "Amazing Grace",
        type: "song" as const,
        slides: [
          { id: "a", kind: "lyric", section: "Verse 1", lines: ["First words"] },
          { id: "b", kind: "lyric", section: "Chorus", lines: ["Second words"] },
        ],
      },
    ];
    Element.prototype.scrollIntoView = () => {};
    Element.prototype.scrollTo = () => {};
    await act(async () => root.render(<PhoneViewer sets={sets} activeId="s1" liveSlideId="b" />));
    const marked = host.querySelectorAll('[aria-current="true"]');
    expect(marked.length).toBe(1);
    expect(marked[0].textContent).toContain("Second words");
    await act(async () =>
      root.render(<PhoneViewer sets={sets} activeId="s1" liveSlideId={null} />),
    );
    expect(host.querySelectorAll('[aria-current="true"]').length).toBe(0);
    act(() => root.unmount());
    host.remove();
  });
});

describe("media auto advance runs only on a device that drives the slides", () => {
  const roles = ["off", "starting", "control", "ended", "ask", "watch", "lost"] as const;

  it.each(roles)("role %s", async (role) => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const media = {
      id: "m",
      name: "Photos",
      kind: "media",
      slides: [
        { id: "p1", kind: "image", lines: [] },
        { id: "p2", kind: "image", lines: [] },
      ],
      autoAdvanceMs: 3000,
      createdAt: 0,
      updatedAt: 0,
    } as unknown as PhytoSet;
    useLibrary.setState({ sets: { m: media } });
    useLive.setState({
      setId: "m",
      slideId: "p1",
      slideOcc: 0,
      blackout: false,
      videoEnded: false,
    });
    useControl.setState({ role });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<MediaAutoAdvance />));
    await act(async () => vi.advanceTimersByTime(3500));
    const drives = !["ask", "watch", "lost"].includes(role);
    expect(useLive.getState().slideId).toBe(drives ? "p2" : "p1");
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });
});
