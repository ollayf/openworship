import { expect, it, vi } from "vitest";
import { reloadOnStaleBuild } from "@/lib/stale-build";

function setup(start = 1_000_000) {
  const target = new EventTarget();
  const kept = new Map<string, string>();
  const store = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  };
  const reload = vi.fn();
  const clock = { at: start };
  reloadOnStaleBuild({
    target: target as unknown as Window,
    store,
    reload,
    now: () => clock.at,
  });
  const fail = () => {
    const event = new Event("vite:preloadError", { cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  return { fail, reload, clock };
}

it("reloads the page when a file of the old build is gone", () => {
  const { fail, reload } = setup();
  const event = fail();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(event.defaultPrevented).toBe(true);
});

it("does not reload again within a minute, so a truly missing file cannot loop", () => {
  const { fail, reload, clock } = setup();
  fail();
  clock.at += 30_000;
  const second = fail();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(second.defaultPrevented).toBe(false);
});

it("reloads again for a later deploy", () => {
  const { fail, reload, clock } = setup();
  fail();
  clock.at += 61_000;
  fail();
  expect(reload).toHaveBeenCalledTimes(2);
});
