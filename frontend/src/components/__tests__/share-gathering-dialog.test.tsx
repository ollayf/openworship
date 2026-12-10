import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, forwardRef } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("qrcode.react", () => ({
  QRCodeCanvas: forwardRef<HTMLCanvasElement, { value: string; "aria-label"?: string }>(
    ({ value, ...rest }, ref) => <canvas ref={ref} data-qr={value} {...rest} />,
  ),
}));

import {
  LINKS_LAST,
  PhoneShareButton,
  PROJECTION_LINK_WHAT,
  SHEET_LINK_WHAT,
  ShareGatheringDialog,
} from "@/components/ShareGatheringDialog";
import { useControl } from "@/lib/live-control";

const SHEET = "https://example.test/sheet/R1_goZD6ttW";
const PROJECTION = "https://example.test/projection/aBc-Xy_9";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  useControl.setState({ sheetUrl: null, projectionUrl: null });
});

const dialog = () => document.querySelector("[role=dialog]") as HTMLElement;
const text = () => dialog().textContent ?? "";
const region = (name: string) =>
  dialog().querySelector(`section[aria-label="${name}"]`) as HTMLElement | null;
const buttons = () => [...dialog().querySelectorAll("button")];

async function show(phone = false) {
  await act(async () =>
    root.render(
      <ShareGatheringDialog
        open
        onOpenChange={() => {}}
        gatheringName="Sunday"
        sheetUrl={SHEET}
        projectionUrl={PROJECTION}
        phone={phone}
      />,
    ),
  );
}

describe("Share in a Live session", () => {
  it("shows the Sheet link and the Projection link, each with its name, Copy and a QR code", async () => {
    await show();
    expect(dialog().querySelector("h2")?.textContent).toBe("Share Sunday");
    for (const [name, url, what] of [
      ["Sheet link", SHEET, SHEET_LINK_WHAT],
      ["Projection link", PROJECTION, PROJECTION_LINK_WHAT],
    ]) {
      const part = region(name)!;
      expect(part.querySelector("h3")?.textContent).toBe(name);
      expect(part.textContent).toContain(what);
      expect(part.textContent).toContain(url);
      expect(part.querySelector("canvas")?.getAttribute("data-qr")).toBe(url);
      expect(part.querySelector(`button[aria-label="Copy ${name}"]`)).toBeTruthy();
    }
    expect(text()).toContain(LINKS_LAST);
  });

  it("has nothing to switch on or off and no new link", async () => {
    await show();
    const said = text().toLowerCase();
    for (const gone of ["turn on", "turn off", "switched off", "is off", "screen link"]) {
      expect(said).not.toContain(gone);
    }
    expect(buttons().map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "Copy Sheet link",
      "Copy Projection link",
      "Close",
    ]);
  });

  it("copies each link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await show();
    await act(async () => region("Projection link")!.querySelector("button")!.click());
    expect(writeText).toHaveBeenCalledWith(PROJECTION);
    await act(async () => region("Sheet link")!.querySelector("button")!.click());
    expect(writeText).toHaveBeenLastCalledWith(SHEET);
  });

  it("prints both links in their own case, as they must be typed", async () => {
    await show();
    for (const url of [SHEET, PROJECTION]) {
      const shown = [...dialog().querySelectorAll("span")].find((s) => s.textContent === url)!;
      expect(shown.closest(".uppercase")).toBeNull();
    }
  });

  it("on the phone, offers the phone's share menu for each link", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    await show(true);
    await act(async () =>
      (dialog().querySelector('button[aria-label="Share Projection link"]') as HTMLElement).click(),
    );
    expect(share).toHaveBeenCalledWith({ title: "Projection link", url: PROJECTION });
    expect(dialog().querySelector('button[aria-label="Share Sheet link"]')).toBeTruthy();
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
  });

  it("the phone's Share button shows only while the session has its links", async () => {
    await act(async () => root.render(<PhoneShareButton gatheringName="Sunday" />));
    expect(host.querySelector('button[aria-label="Share"]')).toBeNull();
    await act(async () => useControl.setState({ sheetUrl: SHEET, projectionUrl: PROJECTION }));
    await act(async () =>
      (host.querySelector('button[aria-label="Share"]') as HTMLElement).click(),
    );
    expect(region("Sheet link")?.textContent).toContain(SHEET);
    expect(region("Projection link")?.textContent).toContain(PROJECTION);
  });
});
