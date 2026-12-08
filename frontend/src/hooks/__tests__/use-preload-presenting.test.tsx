import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const loadRouteChunk = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({
    routesById: { "/present": { id: "/present" }, "/output": { id: "/output" } },
    loadRouteChunk,
  }),
}));

import { usePreloadPresenting } from "@/hooks/use-preload-presenting";

function Probe() {
  usePreloadPresenting();
  return null;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  loadRouteChunk.mockClear();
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

it("loads Present's and Output's code soon after Home shows, so Present opens offline", async () => {
  await act(async () => root.render(<Probe />));
  await act(async () => vi.advanceTimersByTime(5000));
  const loaded = loadRouteChunk.mock.calls
    .map((c) => (c as unknown as [{ id: string }])[0].id)
    .sort();
  expect(loaded).toEqual(["/output", "/present"]);
});

it("offline, it waits for the connection before loading", async () => {
  vi.stubGlobal("navigator", { ...navigator, onLine: false });
  await act(async () => root.render(<Probe />));
  await act(async () => vi.advanceTimersByTime(5000));
  expect(loadRouteChunk).not.toHaveBeenCalled();
  vi.stubGlobal("navigator", { ...navigator, onLine: true });
  await act(async () => window.dispatchEvent(new Event("online")));
  await act(async () => vi.advanceTimersByTime(5000));
  expect(loadRouteChunk).toHaveBeenCalledTimes(2);
});
