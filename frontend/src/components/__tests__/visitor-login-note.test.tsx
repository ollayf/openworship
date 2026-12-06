import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

const signedIn = vi.hoisted(() => ({ value: false }));
const native = vi.hoisted(() => ({ value: null as "ios" | "android" | null }));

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
}));
vi.mock("@/api/client", async (real) => ({
  ...(await real<typeof import("@/api/client")>()),
  clientConfig: () => Promise.resolve({ signin: "supabase", providers: ["google"] }),
}));
vi.mock("@/lib/authStore", async (real) => ({
  ...(await real<typeof import("@/lib/authStore")>()),
  useIsSignedIn: () => signedIn.value,
}));
vi.mock("@/hooks/use-native-app", () => ({ useNativeApp: () => native.value }));
vi.mock("@/hooks/use-phone-layout", () => ({ usePhoneLayout: () => false }));
vi.mock("@/hooks/use-image-ready", () => ({ useImageReady: () => "instant" }));

import { Route } from "@/routes/login";
import { useLibrary } from "@/lib/store";

const WARNING =
  "What you made without an account will not be in your account. Signing in now loses it.";

describe("the login page warns a visitor who has made something", () => {
  let host: HTMLDivElement;
  let root: Root;
  const Login = (Route as unknown as { component: ComponentType }).component;

  const show = async () => {
    await act(async () => root.render(<Login />));
    await act(async () => {});
  };
  const warning = () =>
    [...document.querySelectorAll("p")].find((p) => p.textContent === WARNING) ?? null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    signedIn.value = false;
    native.value = null;
    useLibrary.setState({ order: [], gatheringOrder: [] });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows the warning above the sign-in buttons once an Item exists", async () => {
    useLibrary.setState({ order: ["s1"] });
    await show();
    const p = warning();
    expect(p).not.toBeNull();
    expect(p!.className.split(" ")).toEqual(
      expect.arrayContaining(["mono", "uppercase", "text-xs", "text-foreground"]),
    );
    const google = [...document.querySelectorAll("button")].find((b) =>
      /google/i.test(b.textContent ?? ""),
    )!;
    expect(p!.compareDocumentPosition(google) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows it once a Set exists", async () => {
    useLibrary.setState({ gatheringOrder: ["g1"] });
    await show();
    expect(warning()).not.toBeNull();
  });

  it("says nothing to a visitor who has made nothing, or in the app", async () => {
    await show();
    expect(warning()).toBeNull();
    useLibrary.setState({ order: ["s1"] });
    native.value = "ios";
    await show();
    expect(warning()).toBeNull();
  });
});
