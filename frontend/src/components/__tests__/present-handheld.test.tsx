import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

const nav = vi.hoisted(() => ({ to: [] as unknown[] }));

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
  useNavigate: () => (o: unknown) => nav.to.push(o),
  useRouter: () => ({ history: { back: vi.fn() } }),
  useBlocker: () => {},
}));
vi.mock("@/hooks/use-native-app", () => ({ useNativeApp: () => null }));
vi.mock("@/hooks/use-phone-layout", () => ({ usePhoneLayout: () => false }));
vi.mock("@/adapters/live-channel", async (real) => ({
  ...(await real<typeof import("@/adapters/live-channel")>()),
  listen: () => ({ close() {} }),
}));

import { Route } from "@/routes/present";
import { useLibrary } from "@/lib/store";
import { useAuthStore } from "@/lib/authStore";
import { leave } from "@/lib/live-control";
import { markKnown } from "@/lib/library-api";
import { handheldDevice } from "@/lib/device";
import { isTablet } from "@/lib/native-app";

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD =
  "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID_PHONE =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141 Mobile Safari/537.36";
const ANDROID_TABLET =
  "Mozilla/5.0 (Linux; Android 15; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141 Safari/537.36";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141 Safari/537.36";
const IPHONE_APP = `${IPHONE} phyto-app/ios`;
const IPAD_APP = `${IPAD} phyto-app/ios`;
const ANDROID_APP = `${ANDROID_PHONE} phyto-app/android`;

const as = (ua: string, touch: number) => {
  Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
  Object.defineProperty(navigator, "maxTouchPoints", { value: touch, configurable: true });
};

const calls: { url: string; body: Record<string, unknown> | undefined }[] = [];
const liveOut = {
  id: "L1",
  set_id: "g1",
  workspace_id: "w",
  operator_id: null,
  projection_code: "P1",
  projection_url: "http://x/projection/P1",
  sheet_code: "S1",
  sheet_url: "http://x/sheet/S1",
  join_code: "J1",
  join_url: "http://x/live/J1",
  started_at: new Date().toISOString(),
  last_change_at: new Date().toISOString(),
  ended_at: null,
  screens: 0,
  held: ["computer", "phone"],
  control: "yes",
  seq: 1,
  state: {},
  content: "1:",
  channel: { kind: "local", path: "/api/live-channel", topic: "join-J1" },
};

let host: HTMLDivElement;
let root: Root;
const Present = (Route as unknown as { component: ComponentType }).component;

const show = async () => {
  await act(async () => root.render(<Present />));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};
const close = async () => {
  await act(async () => root.unmount());
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};
const starts = () => calls.filter((c) => c.url === "/api/sets/g1/live");
const releases = () => calls.filter((c) => c.url === "/api/live/L1/release");
const menu = () => document.querySelector<HTMLButtonElement>('button[aria-label="Menu"]');
const home = () => document.querySelector('a[aria-label="Home"]');
const entries = () =>
  [...document.querySelectorAll("button")]
    .map((b) => b.textContent?.trim())
    .filter((t) => ["Remote", "Screen", "Sheet", "Home"].includes(t ?? ""));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("IntersectionObserver", Watcher);
  vi.stubGlobal("ResizeObserver", Watcher);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  calls.length = 0;
  nav.to = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url === "/api/sets/g1/live" || url.startsWith("/api/live/L1")) {
        return Response.json(liveOut);
      }
      return Response.json([]);
    }),
  );
  markKnown("g1");
  useAuthStore.setState({ session: { user: { id: "u" } } as never, isLoading: false });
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
  leave();
  host.remove();
  useAuthStore.setState({ session: null, isLoading: false });
  vi.unstubAllGlobals();
});

describe("the place a device takes", () => {
  it.each([
    ["an iPhone, upright or sideways", IPHONE, 5, true],
    ["an iPad", IPAD, 5, true],
    ["an iPad that reports a Mac", MAC, 5, true],
    ["an Android phone", ANDROID_PHONE, 5, true],
    ["an Android tablet", ANDROID_TABLET, 5, true],
    ["the iPhone app", IPHONE_APP, 5, true],
    ["the iPad app", IPAD_APP, 5, true],
    ["the Android app", ANDROID_APP, 5, true],
    ["a Mac", MAC, 0, false],
    ["a Windows computer", WINDOWS, 0, false],
    ["a Windows computer with a touch screen", WINDOWS, 10, false],
  ])("%s: handheld is %s", (_name, ua, touch, handheld) => {
    expect(handheldDevice(ua, touch)).toBe(handheld);
  });

  it("every device the layout counts as a tablet is a phone or tablet for the place", () => {
    for (const [ua, touch] of [
      [IPAD, 5],
      [MAC, 5],
      [ANDROID_TABLET, 5],
      [IPAD_APP, 5],
      [IPHONE, 5],
      [MAC, 0],
      [WINDOWS, 10],
    ] as const) {
      if (isTablet(ua, touch)) expect(handheldDevice(ua, touch)).toBe(true);
    }
  });
});

describe("Present on a phone or tablet is its Remote", () => {
  it.each([
    ["a phone held sideways", IPHONE, 5],
    ["a tablet", IPAD, 5],
    ["an iPad that reports a Mac", MAC, 5],
    ["the iPhone app held sideways", IPHONE_APP, 5],
  ])("%s takes the phone's place, never the computer's", async (_name, ua, touch) => {
    as(ua, touch);
    await show();
    expect(starts()).toHaveLength(1);
    expect(starts()[0].body).toMatchObject({ slot: "phone" });
  });

  it("carries the menu in place of Home, listing Screen, Sheet and Home", async () => {
    as(IPAD, 5);
    await show();
    expect(home()).toBeNull();
    expect(menu()).not.toBeNull();
    await act(async () => menu()!.click());
    expect(entries()).toEqual(["Screen", "Sheet", "Home"]);
    const screen = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Screen",
    )!;
    await act(async () => screen.click());
    expect(nav.to).toEqual([{ href: "/projection/P1", replace: true }]);
  });

  it("frees the phone's place at once when it is left", async () => {
    as(IPHONE, 5);
    await show();
    const device = starts()[0].body!.device;
    await close();
    expect(releases()).toHaveLength(1);
    expect(releases()[0].body).toEqual({ device });
  });
});

describe("Present on a computer is unchanged", () => {
  it.each([
    ["a Mac", MAC, 0],
    ["a Windows computer", WINDOWS, 0],
  ])(
    "%s takes the computer's place, keeps Home, has no menu, and frees nothing on leaving",
    async (_n, ua, touch) => {
      as(ua, touch);
      await show();
      expect(starts()[0].body).toMatchObject({ slot: "computer" });
      expect(home()).not.toBeNull();
      expect(menu()).toBeNull();
      await close();
      expect(releases()).toHaveLength(0);
    },
  );
});
