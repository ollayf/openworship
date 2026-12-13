import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";

const server = vi.hoisted(() => ({ answer: null as unknown, joins: [] as string[] }));
const nav = vi.hoisted(() => ({ to: [] as unknown[] }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: object) => ({ options: opts, useParams: () => ({ code: "P1" }) }),
  Navigate: () => null,
  Link: () => null,
  useNavigate: () => (o: unknown) => nav.to.push(o),
}));
vi.mock("@/api/client", async (real) => ({
  ...(await real<typeof import("@/api/client")>()),
  get: vi.fn(async (path: string) => {
    if (path.startsWith("/live/join/")) {
      server.joins.push(path);
      return { live_id: "l", set_id: "s", workspace_id: "w", may_control: true };
    }
    return structuredClone(server.answer);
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

const view = (slide: Record<string, unknown>) => ({
  set: {
    id: "set1",
    title: "Sunday",
    entries: [{ id: "e1", item_id: "item1", arrangement: null, hidden_sections: null }],
    items: [{ id: "item1", kind: "song", title: "Morning", content: { slides: [slide] } }],
    settings: {},
  },
  live: { seq: 1, state: { setId: "item1", slideId: slide.id } },
  channel: { kind: "local", path: "/api/live-channel", topic: "screen-P1" },
  codes: { projection: "P1", sheet: "S1", join: "J1" },
});
const LYRIC = { id: "s1", kind: "lyric", lines: ["Morning has broken"] };
const VIDEO = { id: "v1", kind: "video", videoSource: "url", videoUrl: "https://x.test/a.mp4" };

let host: HTMLDivElement;
let root: Root;
let fullscreen: ReturnType<typeof vi.fn>;

const settle = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const as = (ua: string, touch: number) => {
  Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
  Object.defineProperty(navigator, "maxTouchPoints", { value: touch, configurable: true });
};
const tap = async (el: Element = host.firstElementChild!) => {
  await act(async () => {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};
const menu = () => host.querySelector('button[aria-label="Menu"]');
const buttons = () => [...host.querySelectorAll("button")].map((b) => b.textContent?.trim());

async function open() {
  const { Route } = await import("@/routes/projection.$code");
  const Page = Route.options.component as ComponentType;
  act(() => root.render(<Page />));
  await settle();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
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
  fullscreen = vi.fn(async () => {});
  Element.prototype.requestFullscreen = fullscreen as never;
  server.answer = view(LYRIC);
  server.joins = [];
  nav.to = [];
  useAuthStore.setState({ session: null, isLoading: false });
  as(MAC, 0);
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

describe("the Projection link opens straight on the Slide", () => {
  it("shows no Connect a screen box", async () => {
    await open();
    expect(document.body.textContent).toContain("Morning has broken");
    expect(document.body.textContent).not.toContain("Connect a screen");
    expect(document.body.textContent).not.toContain("Add to Home Screen");
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("never makes the page full screen by itself, tapped or not", async () => {
    await open();
    await tap();
    for (const b of document.querySelectorAll("button")) {
      await act(async () => (b as HTMLButtonElement).click());
    }
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    });
    await settle(1000);
    expect(fullscreen).not.toHaveBeenCalled();
  });

  it("asks for a tap only while a video Slide shows on an untouched page", async () => {
    await open();
    expect(document.body.textContent).not.toContain("Tap to enable video playback");
    act(() => root.unmount());
    root = createRoot(host);
    server.answer = view(VIDEO);
    await open();
    expect(document.body.textContent).toContain("Tap to enable video playback");
    await act(async () => {
      window.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(document.body.textContent).not.toContain("Tap to enable video playback");
  });

  it("a key press counts as the first touch too", async () => {
    server.answer = view(VIDEO);
    await open();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));
    });
    expect(document.body.textContent).not.toContain("Tap to enable video playback");
  });
});

describe("the Screen view's menu", () => {
  it("is hidden on a phone until the screen is tapped, and gone 3 seconds later", async () => {
    as(IPHONE, 5);
    await open();
    expect(menu()).toBeNull();
    await tap();
    expect(menu()).not.toBeNull();
    await settle(2900);
    expect(menu()).not.toBeNull();
    await settle(200);
    expect(menu()).toBeNull();
  });

  it("signed out, lists Remote through sign-in and Sheet, and switches in place", async () => {
    as(IPHONE, 5);
    await open();
    await tap();
    await act(async () => (menu() as HTMLButtonElement).click());
    expect(buttons()).toEqual(expect.arrayContaining(["Remote", "Sheet"]));
    expect(buttons()).not.toContain("Home");
    expect(buttons()).not.toContain("Screen");
    const sheet = [...host.querySelectorAll("button")].find((b) => b.textContent === "Sheet")!;
    await act(async () => sheet.click());
    expect(nav.to).toEqual([{ href: "/sheet/S1", replace: true }]);
  });

  it("stays while its menu is open", async () => {
    as(IPHONE, 5);
    await open();
    await tap();
    await act(async () => (menu() as HTMLButtonElement).click());
    await settle(5000);
    expect(menu()).not.toBeNull();
  });

  it("signed in, offers Home as well, and Remote once allowed", async () => {
    as(IPHONE, 5);
    useAuthStore.setState({ session: { user: { id: "u" } } as never, isLoading: false });
    await open();
    await tap();
    await act(async () => (menu() as HTMLButtonElement).click());
    await settle();
    expect(server.joins).toEqual(["/live/join/J1"]);
    expect(buttons().filter((b) => ["Remote", "Sheet", "Home"].includes(b!))).toEqual([
      "Remote",
      "Sheet",
      "Home",
    ]);
  });

  it("never shows on a computer", async () => {
    await open();
    await tap();
    expect(menu()).toBeNull();
  });
});
