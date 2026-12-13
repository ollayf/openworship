import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";

const server = vi.hoisted(() => ({ may: true, joins: [] as string[] }));
const nav = vi.hoisted(() => ({ to: [] as unknown[] }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: object) => ({ options: opts, useParams: () => ({ code: "C1" }) }),
  Navigate: () => null,
  Link: ({ children }: { children?: unknown }) => children ?? null,
  useNavigate: () => (o: unknown) => nav.to.push(o),
}));
vi.mock("@/api/client", async (real) => ({
  ...(await real<typeof import("@/api/client")>()),
  get: vi.fn(async (path: string) => {
    if (path.startsWith("/live/join/")) {
      server.joins.push(path);
      return { live_id: "l", set_id: "s", workspace_id: "w", may_control: server.may };
    }
    return {
      set: {
        id: "set1",
        title: "Sunday",
        entries: [{ id: "e1", item_id: "item1", arrangement: null, hidden_sections: null }],
        items: [
          {
            id: "item1",
            kind: "song",
            title: "Morning",
            content: { slides: [{ id: "s1", kind: "lyric", lines: ["Morning has broken"] }] },
          },
        ],
        settings: {},
      },
      live: { seq: 1, state: { setId: "item1", slideId: "s1" } },
      channel: { kind: "local", path: "/api/live-channel", topic: "t" },
      codes: { projection: "P1", sheet: "S1", join: "J1" },
    };
  }),
}));
vi.mock("@/adapters/live-channel", async (real) => ({
  ...(await real<typeof import("@/adapters/live-channel")>()),
  listen: () => ({ close() {} }),
}));

import { useAuthStore } from "@/lib/authStore";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

let host: HTMLDivElement;
let root: Root;

const settle = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const as = (ua: string, touch: number) => {
  Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
  Object.defineProperty(navigator, "maxTouchPoints", { value: touch, configurable: true });
};
const signIn = () =>
  useAuthStore.setState({ session: { user: { id: "u" } } as never, isLoading: false });
const words = () => [...host.querySelectorAll("button")].map((b) => b.textContent?.trim());

async function openMenu(route: "sheet" | "live") {
  const { Route } =
    route === "sheet" ? await import("@/routes/sheet.$code") : await import("@/routes/live.$code");
  const Page = Route.options.component as ComponentType;
  act(() => root.render(<Page />));
  await settle();
  await settle();
  await act(async () =>
    (host.querySelector('button[aria-label="Settings"]') as HTMLElement).click(),
  );
  await settle();
}
const pick = async (label: string) => {
  const b = [...host.querySelectorAll("button")].find((x) => x.textContent === label)!;
  await act(async () => b.click());
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  server.may = true;
  server.joins = [];
  nav.to = [];
  useAuthStore.setState({ session: null, isLoading: false });
  as(IPHONE, 5);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the Sheet link on a phone", () => {
  it("signed out, its menu offers Remote through sign-in and the Screen", async () => {
    await openMenu("sheet");
    expect(words()).toEqual(expect.arrayContaining(["Remote", "Screen"]));
    expect(words()).not.toContain("Sheet");
    await pick("Screen");
    await pick("Remote");
    expect(nav.to).toEqual([
      { href: "/projection/P1", replace: true },
      { href: "/login?next=%2Flive%2FJ1", replace: false },
    ]);
  });

  it("signed in and allowed to present, Remote opens the Remote for that Set", async () => {
    signIn();
    await openMenu("sheet");
    expect(server.joins).toEqual(["/live/join/J1"]);
    await pick("Remote");
    expect(nav.to).toEqual([{ href: "/live/J1", replace: true }]);
  });

  it("signed in and not allowed, there is no Remote", async () => {
    signIn();
    server.may = false;
    await openMenu("sheet");
    expect(words()).toContain("Screen");
    expect(words()).not.toContain("Remote");
  });

  it("on a computer the menu has no switch", async () => {
    as(MAC, 0);
    await openMenu("sheet");
    expect(words()).toContain("QR Code");
    expect(words()).not.toContain("Screen");
    expect(words()).not.toContain("Remote");
  });
});

describe("the Follower page the QR code opens, on a phone", () => {
  it("signed out, offers Remote through sign-in and the Screen", async () => {
    await openMenu("live");
    expect(words()).toEqual(expect.arrayContaining(["Remote", "Screen"]));
    await pick("Screen");
    expect(nav.to).toEqual([{ href: "/projection/P1", replace: true }]);
  });

  it("signed in and not allowed, offers the Screen only", async () => {
    signIn();
    server.may = false;
    await openMenu("live");
    expect(words()).toContain("Screen");
    expect(words()).not.toContain("Remote");
  });
});
