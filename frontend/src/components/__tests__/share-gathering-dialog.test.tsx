import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef } from "react";
import { createRoot, type Root } from "react-dom/client";

const api = vi.hoisted(() => ({ ensureSetLink: vi.fn(), switchOffSetLink: vi.fn() }));
vi.mock("@/lib/library-api", async (real) => ({
  ...(await real<typeof import("@/lib/library-api")>()),
  ...api,
}));
const notice = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("@/lib/notice", async (real) => ({
  ...(await real<typeof import("@/lib/notice")>()),
  ...notice,
}));
vi.mock("@/lib/authStore", async (real) => ({
  ...(await real<typeof import("@/lib/authStore")>()),
  useIsSignedIn: () => true,
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("qrcode.react", () => ({
  QRCodeCanvas: forwardRef<HTMLCanvasElement, { value: string }>(({ value }, ref) => (
    <canvas ref={ref} data-qr={value} />
  )),
}));

import { ShareGatheringDialog } from "@/components/ShareGatheringDialog";
import { useSetLink } from "@/hooks/use-set-link";
import { liveLinkUrl } from "@/lib/share-origin";
import { useLibrary } from "@/lib/store";

const SCREEN = "https://example.test/screen/aBc-Xy_9";
const WHY =
  "Turn it on so anyone with it can follow this set on their own phone, without an account.";
const OFF = `The link is off. ${WHY}`;

function Harness({
  open,
  step,
  live,
  onOpenChange,
  onGoLive,
}: {
  open: boolean;
  step: "share" | "confirm";
  live: boolean;
  onOpenChange: (o: boolean) => void;
  onGoLive?: () => Promise<void>;
}) {
  const share = useSetLink({ gatheringId: "g1", enabled: open });
  return (
    <ShareGatheringDialog
      open={open}
      onOpenChange={onOpenChange}
      step={step}
      onGoLive={onGoLive}
      gatheringId="g1"
      showPreview={false}
      shareUrl={share.slug ? liveLinkUrl(share.slug) : ""}
      gatheringName="Sunday"
      isLive={live}
      screenUrl={live ? SCREEN : ""}
      onTurnOn={share.turnOn}
      onTurnOff={share.turnOff}
      onRenew={share.renew}
    />
  );
}

function setLink(code: string) {
  useLibrary.setState((s) => ({
    gatherings: { ...s.gatherings, g1: { ...s.gatherings.g1, share_token: code } },
  }));
}

function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent === text,
  );
  if (!found) throw new Error(`no button ${text}`);
  return found;
}

const press = (b: HTMLButtonElement) => act(async () => b.click());
const text = () => document.body.textContent ?? "";
const title = () => document.querySelector("[role=dialog] h2")?.textContent;

function shownAs(address: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>("span")].find(
    (el) => el.textContent === address,
  );
  if (!found) throw new Error(`no address ${address}`);
  return found;
}

describe("Share dialog and the Set link", () => {
  let host: HTMLDivElement;
  let root: Root;
  const refresh = vi.fn();
  const onOpenChange = vi.fn();

  const show = async (over: Partial<Parameters<typeof Harness>[0]> = {}) => {
    await act(async () =>
      root.render(<Harness open step="share" live={false} onOpenChange={onOpenChange} {...over} />),
    );
    await act(async () => {});
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    api.ensureSetLink.mockReset();
    api.switchOffSetLink.mockReset();
    notice.notify.mockReset();
    refresh.mockReset();
    onOpenChange.mockReset();
    useLibrary.setState({
      gatherings: {
        g1: {
          id: "g1",
          name: "Sunday",
          setIds: [],
          share_token: "",
          is_live: false,
          live_started_at: null,
          createdAt: 0,
          updatedAt: 0,
        },
      },
      refreshLiveState: refresh,
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("opening the dialog of a Set whose link is off switches nothing on", async () => {
    await show();
    expect(api.ensureSetLink).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
    expect(title()).toBe("Your link is off");
    expect(text()).not.toContain("Share your link");
    expect(text()).toContain(WHY);
    expect(text()).not.toContain(OFF);
    expect(button("Turn on link")).toBeTruthy();
    expect(text()).not.toContain("/follow/");
    expect(text()).not.toContain("Download PNG");
    expect(text()).not.toContain("until you turn it off");
  });

  it("Turn on link switches it on and then shows the address", async () => {
    api.ensureSetLink.mockImplementation(async () => {
      return { code: "abc123", url: "https://example.test/follow/abc123" };
    });
    await show();
    await press(button("Turn on link"));
    expect(api.ensureSetLink).toHaveBeenCalledWith("g1", false);
    expect(text()).toContain("/follow/abc123");
    expect(title()).toBe("Share your link!");
    expect(text()).toContain("Download PNG");
    expect(text()).toContain("This set can be followed at this link until you turn it off.");
    expect(text()).not.toContain(WHY);
  });

  it("a failure to switch it on shows the notice and keeps the off state", async () => {
    api.ensureSetLink.mockRejectedValue(new Error("No set with this id"));
    await show();
    await press(button("Turn on link"));
    expect(notice.notify).toHaveBeenCalledWith("No set with this id", "error");
    expect(text()).toContain(WHY);
    expect(button("Turn on link").disabled).toBe(false);
  });

  it("Turn off link keeps the dialog open on the off state and does not switch it back on", async () => {
    setLink("abc123");
    api.switchOffSetLink.mockResolvedValue(undefined);
    await show();
    expect(text()).toContain("/follow/abc123");
    await press(button("Turn off link"));
    await act(async () => {});
    expect(api.switchOffSetLink).toHaveBeenCalledWith("g1");
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(title()).toBe("Your link is off");
    expect(text()).toContain(WHY);
    expect(api.ensureSetLink).not.toHaveBeenCalled();
  });

  it("going live with the link off shows the Screen link and the off state, and switches nothing on", async () => {
    let live = false;
    const onGoLive = vi.fn(async () => {
      live = true;
    });
    await show({ step: "confirm", onGoLive });
    expect(title()).toBe("Go live with Sunday!");
    await press(button("Go Live"));
    await show({ step: "confirm", onGoLive, live });
    expect(onGoLive).toHaveBeenCalled();
    expect(api.ensureSetLink).not.toHaveBeenCalled();
    expect(text()).toContain("Screen link");
    expect(text()).toContain(SCREEN);
    expect(text()).toContain(OFF);
    expect(title()).toBe("Share Sunday");
    expect(title()).not.toContain("is live");
    expect(text()).not.toContain("to your friends");
    expect(button("Turn on link")).toBeTruthy();
    expect(text()).not.toContain("Going Live...");
  });

  it("live with the link off, the off note and Turn on link fill the width the Screen link bar sets", async () => {
    await show({ live: true });
    const off = button("Turn on link").parentElement!;
    expect(off.className.split(" ")).toContain("w-full");
    expect(off.className).not.toContain("25rem");
    const note = [...off.querySelectorAll("p")].find((p) => p.textContent === OFF)!;
    expect(note.className.split(" ")).toEqual(expect.arrayContaining(["w-0", "min-w-full"]));
  });

  it("prints the Set link and the Screen link in their own case, as they must be typed", async () => {
    setLink("R1_goZD6ttW");
    await show({ live: true });
    for (const address of [liveLinkUrl("R1_goZD6ttW"), SCREEN]) {
      const el = shownAs(address);
      expect(el.closest(".uppercase")).toBeNull();
    }
  });

  it("while live with the link on, both links show as before", async () => {
    setLink("abc123");
    await show({ live: true });
    expect(text()).toContain("/follow/abc123");
    expect(text()).toContain(SCREEN);
    expect(button("Turn off link")).toBeTruthy();
    expect(button("New link")).toBeTruthy();
    expect(title()).toBe("Share Sunday to your friends!");
    expect(text()).not.toContain(WHY);
  });
});
