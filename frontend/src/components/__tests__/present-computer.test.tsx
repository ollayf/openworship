import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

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
  useIsSignedIn: () => false,
}));
vi.mock("@/hooks/use-native-app", () => ({ useNativeApp: () => null }));
vi.mock("@/hooks/use-phone-layout", () => ({ usePhoneLayout: () => false }));

import { Route } from "@/routes/present";
import { useGatheringSections, useLibrary, useLive } from "@/lib/store";
import type { Set as PhytoSet, Slide } from "@/lib/types";

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const lyric = (id: string, section: string): Slide => ({
  id,
  kind: "lyric",
  section,
  lines: [`${id} words`],
});
const song = (id: string, slides: Slide[]): PhytoSet => ({
  id,
  name: `Song ${id}`,
  kind: "song",
  slides,
  createdAt: 0,
  updatedAt: 0,
});

describe("Present's arrow keys on a computer", () => {
  let host: HTMLDivElement;
  let root: Root;
  const Present = (Route as unknown as { component: ComponentType }).component;

  const show = async () => {
    await act(async () => root.render(<Present />));
    await act(async () => {});
  };
  const press = async (key: string) => {
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key }));
    });
  };
  const at = () => {
    const l = useLive.getState();
    return `${l.setId}:${l.slideId}:${l.slideOcc ?? 0}`;
  };
  const goLive = async (setId: string, slideId: string, occ = 0) => {
    await act(async () => useLive.getState().go(setId, slideId, occ));
  };
  const sections = async (hidden: Record<string, string[]>, arranged: Record<string, string[]>) => {
    await act(async () => useGatheringSections.getState().hydrate("g1", hidden, arranged));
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
    useLibrary.setState({
      libraryLoaded: true,
      sets: {
        a: song("a", [lyric("a1", "Verse"), lyric("a2", "Chorus")]),
        b: song("b", [lyric("b1", "Verse"), lyric("b2", "Chorus"), lyric("b3", "Bridge")]),
      },
      order: ["a", "b"],
      gatherings: {
        g1: {
          id: "g1",
          name: "Sunday",
          setIds: ["a", "b"],
          is_live: false,
          live_started_at: null,
          createdAt: 0,
          updatedAt: 0,
        },
      },
      gatheringOrder: ["g1"],
    });
    useGatheringSections.setState({ hidden: {}, arranged: {}, loaded: { g1: true } });
    useLive.setState({ setId: null, slideId: null, slideOcc: 0, blackout: false });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("→ on an Item's last Slide goes to the next Item's first", async () => {
    await show();
    await goLive("a", "a2");
    await press("ArrowRight");
    expect(at()).toBe("b:b1:0");
  });

  it("← on an Item's first Slide goes to the previous Item's last", async () => {
    await show();
    await goLive("b", "b1");
    await press("ArrowLeft");
    expect(at()).toBe("a:a2:0");
  });

  it("stops at the ends of the Set", async () => {
    await show();
    await goLive("b", "b3");
    await press("ArrowRight");
    expect(at()).toBe("b:b3:0");
    await goLive("a", "a1");
    await press("ArrowLeft");
    expect(at()).toBe("a:a1:0");
  });

  it("skips a hidden section on the way into the next Item", async () => {
    await sections({ b: ["Verse#0"] }, {});
    await show();
    await goLive("a", "a2");
    await press("ArrowRight");
    expect(at()).toBe("b:b2:0");
    await press("ArrowLeft");
    expect(at()).toBe("a:a2:0");
  });

  it("follows a changed arrangement, repeats included, across Items", async () => {
    await sections({}, { a: ["Chorus#0", "Verse#0", "Chorus#0"], b: ["Bridge#0", "Verse#0"] });
    await show();
    await goLive("a", "a2", 0);
    await press("ArrowRight");
    expect(at()).toBe("a:a1:0");
    await press("ArrowRight");
    expect(at()).toBe("a:a2:1");
    await press("ArrowRight");
    expect(at()).toBe("b:b3:0");
    await press("ArrowLeft");
    expect(at()).toBe("a:a2:1");
  });
});

describe("Present's Output button", () => {
  const pressOutput = async (opened: object | null) => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("IntersectionObserver", Watcher);
    vi.stubGlobal("ResizeObserver", Watcher);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    const open = vi.fn(() => opened);
    vi.stubGlobal("open", open);
    const tabs: { href: string | null; target: string; rel: string[] }[] = [];
    const followed = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      tabs.push({ href: this.getAttribute("href"), target: this.target, rel: this.rel.split(" ") });
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const Present = (Route as unknown as { component: ComponentType }).component;
    await act(async () => root.render(<Present />));
    const button = document.querySelector<HTMLButtonElement>('button[aria-label="Output"]')!;
    await act(async () => button.click());
    act(() => root.unmount());
    host.remove();
    followed.mockRestore();
    vi.unstubAllGlobals();
    return { open, tabs };
  };

  it("opens Output in a window of its own, so it can sit beside Present and stay in view", async () => {
    const { open, tabs } = await pressOutput({});
    expect(open).toHaveBeenCalledTimes(1);
    const [url, target, features] = open.mock.calls[0] as unknown as string[];
    expect([url, target]).toEqual(["/output", "_blank"]);
    expect(String(features).split(",")).toContain("popup");
    expect(tabs).toEqual([]);
  });

  it("still opens Output, in a tab, when the browser or an ad blocker cancels the window", async () => {
    const { open, tabs } = await pressOutput(null);
    expect(open).toHaveBeenCalledTimes(1);
    expect(tabs).toHaveLength(1);
    expect([tabs[0].href, tabs[0].target]).toEqual(["/output", "_blank"]);
    expect(tabs[0].rel).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
  });
});
