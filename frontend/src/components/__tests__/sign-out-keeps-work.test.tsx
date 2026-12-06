import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

const phone = vi.hoisted(() => ({ value: false }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: object) => ({ ...opts, useSearch: () => ({}) }),
  Link: forwardRef<HTMLAnchorElement, { to?: string; children?: ReactNode; className?: string }>(
    ({ to, children, className }, ref) => (
      <a ref={ref} href={to} className={className}>
        {children}
      </a>
    ),
  ),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ history: { back: vi.fn() } }),
}));
vi.mock("@/lib/authStore", async (real) => ({
  ...(await real<typeof import("@/lib/authStore")>()),
  useIsSignedIn: () => true,
  useUserEmail: () => "ada@example.test",
}));
vi.mock("@/hooks/use-native-app", () => ({ useNativeApp: () => null }));
vi.mock("@/hooks/use-phone-layout", () => ({ usePhoneLayout: () => phone.value }));
vi.mock("@/hooks/use-image-ready", () => ({ useImageReady: () => "instant" }));

import { Route } from "@/routes/index";
import { PhoneHome } from "@/components/phone/PhoneHome";
import { useLibrary } from "@/lib/store";

const SAYS =
  "Any live sessions you've started will remain live and accessible to viewers until you end them. Your Items and Sets stay in your account.";

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe("the sign-out dialog says the account keeps its work", () => {
  let host: HTMLDivElement;
  let root: Root;

  const render = async (node: ReactNode) => {
    await act(async () => root.render(node));
    await act(async () => {});
  };
  const press = async (name: string) => {
    const b = [...document.querySelectorAll("button")].find(
      (el) => el.textContent?.trim().toLowerCase() === name.toLowerCase(),
    );
    if (!b) throw new Error(`no button ${name}`);
    await act(async () => b.click());
  };
  const description = () =>
    document.querySelector("[role=alertdialog] p")?.textContent?.replace(/\s+/g, " ").trim();

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("IntersectionObserver", Watcher);
    vi.stubGlobal("ResizeObserver", Watcher);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]", { status: 200 }));
    phone.value = false;
    const set = { id: "s1", name: "Song", kind: "song" as const, slides: [] };
    useLibrary.setState((s) => ({
      libraryLoaded: true,
      sets: { ...s.sets, s1: { ...(s.sets?.s1 ?? {}), ...set } },
      order: ["s1"],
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

  it("on the desktop home", async () => {
    const Home = (Route as unknown as { component: ComponentType }).component;
    await render(<Home />);
    await press("Sign out");
    expect(description()).toBe(SAYS);
  });

  it("in the phone layout's Settings", async () => {
    phone.value = true;
    await render(<PhoneHome tab="settings" />);
    await press("Sign out");
    expect(description()).toBe(SAYS);
  });
});
