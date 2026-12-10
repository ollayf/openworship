import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ApiError } from "@/api/client";

const server = vi.hoisted(() => ({ answer: null as unknown, reads: 0 }));
const channel = vi.hoisted(() => ({ statuses: [] as ((up: boolean) => void)[] }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: object) => ({ options: opts, useParams: () => ({ code: "abc" }) }),
  Navigate: () => null,
  Link: () => null,
  useNavigate: () => vi.fn(),
}));
vi.mock("@/api/client", async (real) => ({
  ...(await real<typeof import("@/api/client")>()),
  get: vi.fn(async () => {
    server.reads++;
    if (server.answer instanceof Error) throw server.answer;
    return structuredClone(server.answer);
  }),
}));
vi.mock("@/adapters/live-channel", async (real) => ({
  ...(await real<typeof import("@/adapters/live-channel")>()),
  listen: (_access: unknown, h: { onStatus?: (up: boolean) => void }) => {
    channel.statuses.push((up) => h.onStatus?.(up));
    queueMicrotask(() => h.onStatus?.(false));
    return { close() {} };
  },
}));

import { usePublicFollow } from "@/hooks/use-public-follow";

const SLIDES = [
  { id: "s1", kind: "lyric", lines: ["Morning has broken"] },
  { id: "s2", kind: "lyric", lines: ["Praise for the singing"] },
];
const view = (seq: number, slideId: string) => ({
  set: {
    id: "set1",
    title: "Sunday",
    entries: [{ id: "e1", item_id: "song1", arrangement: null, hidden_sections: null }],
    items: [{ id: "song1", kind: "song", title: "Morning", content: { slides: SLIDES } }],
    settings: {},
  },
  live: { seq, state: { setId: "song1", slideId } },
  channel: { kind: "local", path: "/api/live-channel", topic: "t1" },
});

let host: HTMLDivElement;
let root: Root;

const settle = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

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
  server.answer = view(1, "s1");
  server.reads = 0;
  channel.statuses = [];
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("a live channel that cannot connect", () => {
  it("the Projection page still shows each new Slide and then the end", async () => {
    const { Route } = await import("@/routes/projection.$code");
    const Page = Route.options.component as ComponentType;
    act(() => root.render(<Page />));
    await settle();
    expect(host.textContent).toContain("Morning has broken");

    server.answer = view(2, "s2");
    await settle(5000);
    expect(host.textContent).toContain("Praise for the singing");

    server.answer = new ApiError(404, "This Projection link has ended");
    await settle(5000);
    expect(host.textContent).toContain("This Projection link has ended");
    expect(host.textContent).not.toContain("Praise for the singing");
  });

  it("the Sheet page still marks each new Slide and then the end", async () => {
    const seen: string[] = [];
    function Probe() {
      const { status, liveSlide } = usePublicFollow("/public/sheet/abc");
      seen.push(`${status}:${liveSlide.id}`);
      return null;
    }
    act(() => root.render(<Probe />));
    await settle();
    expect(seen.at(-1)).toBe("ready:s1");

    server.answer = view(2, "s2");
    await settle(5000);
    expect(seen.at(-1)).toBe("ready:s2");

    server.answer = new ApiError(404, "This link has ended");
    await settle(5000);
    expect(seen.at(-1)).toBe("not-found:s2");
  });

  it("stops re-reading once the channel connects", async () => {
    function Probe() {
      usePublicFollow("/public/sheet/abc");
      return null;
    }
    act(() => root.render(<Probe />));
    await settle();
    await settle(5000);
    const whileDown = server.reads;
    expect(whileDown).toBeGreaterThan(1);

    act(() => channel.statuses.at(-1)!(true));
    await settle();
    const connected = server.reads;
    await settle(30_000);
    expect(server.reads).toBe(connected);
  });
});

describe("an ended Projection link", () => {
  it("says it has ended at once, with no Connect a screen box", async () => {
    server.answer = new ApiError(404, "This Projection link has ended");
    const { Route } = await import("@/routes/projection.$code");
    const Page = Route.options.component as ComponentType;
    act(() => root.render(<Page />));
    await settle();
    expect(document.body.textContent).toContain("This Projection link has ended");
    expect(document.body.textContent).not.toContain("Connect a screen");
  });
});
