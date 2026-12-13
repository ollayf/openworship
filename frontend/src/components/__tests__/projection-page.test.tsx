import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";

const server = vi.hoisted(() => ({
  answer: null as unknown,
  joins: [] as string[],
  joinFails: 0,
  ended: false,
}));
const nav = vi.hoisted(() => ({ to: [] as unknown[] }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: object) => ({ options: opts, useParams: () => ({ code: "P1" }) }),
  Navigate: () => null,
  Link: () => null,
  useNavigate: () => (o: unknown) => nav.to.push(o),
}));
vi.mock("@/api/client", async (real) => {
  const mod = await real<typeof import("@/api/client")>();
  return {
    ...mod,
    get: vi.fn(async (path: string) => {
      if (path.startsWith("/live/join/")) {
        server.joins.push(path);
        if (server.joinFails > 0) {
          server.joinFails -= 1;
          throw new mod.ApiError(503, null);
        }
        return { live_id: "l", set_id: "s", workspace_id: "w", may_control: true };
      }
      if (server.ended) throw new mod.ApiError(404, null);
      return structuredClone(server.answer);
    }),
  };
});
vi.mock("@/adapters/live-channel", async (real) => ({
  ...(await real<typeof import("@/adapters/live-channel")>()),
  listen: () => ({ close() {} }),
}));

import { useAuthStore } from "@/lib/authStore";
import { MAY_CONTROL_RETRY_MS } from "@/hooks/use-phone-views";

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
  server.joinFails = 0;
  server.ended = false;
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

  it("shows the line as Output does: a pill on a dimmed page, in readable type", async () => {
    server.answer = view(VIDEO);
    await open();
    const line = [...host.querySelectorAll("span, p, div")].find(
      (e) => e.children.length === 0 && e.textContent === "Tap to enable video playback",
    )!;
    expect(line.className.split(" ")).toEqual(
      expect.arrayContaining(["rounded-full", "border", "text-lg"]),
    );
    expect(line.className).not.toContain("text-[10px]");
    const page = line.parentElement!;
    expect(page.className.split(" ")).toEqual(
      expect.arrayContaining(["absolute", "inset-0", "bg-black/70"]),
    );
    expect(host.querySelectorAll("button")).toHaveLength(0);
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

  it("signed out, Remote opens sign-in on top of the view, so Back returns to it", async () => {
    as(IPHONE, 5);
    await open();
    await tap();
    await act(async () => (menu() as HTMLButtonElement).click());
    const remote = [...host.querySelectorAll("button")].find((b) => b.textContent === "Remote")!;
    await act(async () => remote.click());
    expect(nav.to).toEqual([
      { href: `/login?next=${encodeURIComponent("/live/J1")}`, replace: false },
    ]);
  });

  it("signed in, one failed check does not hide Remote: it is asked again", async () => {
    as(IPHONE, 5);
    useAuthStore.setState({ session: { user: { id: "u" } } as never, isLoading: false });
    server.joinFails = 1;
    await open();
    await tap();
    await act(async () => (menu() as HTMLButtonElement).click());
    await settle();
    expect(buttons()).not.toContain("Remote");
    await settle(MAY_CONTROL_RETRY_MS);
    expect(server.joins).toHaveLength(2);
    expect(buttons()).toContain("Remote");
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

describe("Turn this phone sideways", () => {
  const upright = () => {
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
  };
  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { value: 1024, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 768, configurable: true });
  });

  it("shows on an upright phone while a running Live session waits for its first Slide", async () => {
    as(IPHONE, 5);
    upright();
    server.answer = { ...view(LYRIC), live: { seq: 0, state: {} } };
    await open();
    expect(document.body.textContent).toContain("Turn this phone sideways");
    expect(document.body.textContent).toContain("Waiting for the operator");
  });

  it("does not show beside the ended message", async () => {
    as(IPHONE, 5);
    upright();
    server.ended = true;
    await open();
    expect(document.body.textContent).toContain("ended");
    expect(document.body.textContent).not.toContain("Turn this phone sideways");
  });
});
