import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/adapters/signin", () => ({
  getSignIn: async () => ({ token: async () => "t" }),
}));

import { setMeta } from "@/lib/library-api";
import { useLibrary, useLive } from "@/lib/store";
import { apiState, operatorTarget, reportNow, setReportTarget } from "@/lib/live-report";
import type { Gathering } from "@/lib/types";

const G = "11111111-1111-4111-8111-111111111111";
const LIVE = "22222222-2222-4222-8222-222222222222";

function gathering(patch: Partial<Gathering> = {}): Gathering {
  return {
    id: G,
    name: "Sunday",
    setIds: ["a", "b"],
    is_live: true,
    live_started_at: Date.now(),
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  };
}

const calls: { url: string; body: unknown }[] = [];

beforeEach(() => {
  calls.length = 0;
  localStorage.clear();
  setMeta.set(G, {
    version: 1,
    entryPairs: [
      ["a", "entry-a"],
      ["b", "entry-b"],
    ],
    live: {
      id: LIVE,
      projection_code: "code",
      projection_url: "http://x/projection/code",
      sheet_code: "sheet",
      sheet_url: "http://x/sheet/sheet",
      join_url: "http://x/live/join",
      started_at: new Date().toISOString(),
      operator_id: null,
    },
  });
  useLibrary.setState({ gatherings: { [G]: gathering() } });
  setReportTarget(() => ({ liveId: LIVE, gatheringId: G, device: "device-0001" }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      if (init?.method === "PUT") {
        return new Response(JSON.stringify({ seq: body.seq }), { status: 200 });
      }
      return new Response(JSON.stringify({ seq: 4 }), { status: 200 });
    }),
  );
});

afterEach(() => {
  setReportTarget(() => null);
  vi.unstubAllGlobals();
  setMeta.clear();
});

describe("live reporting", () => {
  it("targets only the session this device controls, for an item of its Set", () => {
    expect(operatorTarget({ setId: "b" })).toEqual({
      gatheringId: G,
      liveId: LIVE,
      device: "device-0001",
    });
    expect(operatorTarget({ setId: "zzz" })).toBeNull();
    setReportTarget(() => null);
    expect(operatorTarget({ setId: "b" })).toBeNull();
  });

  it("sends the entry the live item sits in", () => {
    const state = apiState(
      { setId: "b", slideId: "s1", slideOcc: 0, blackout: false, clear: false },
      G,
    );
    expect(state).toMatchObject({ setId: "b", slideId: "s1", entryId: "entry-b" });
  });

  it("reports with a seq above the server's, then counts up", async () => {
    useLive.setState({ setId: "a", slideId: "s1" });
    reportNow(true);
    await vi.waitFor(() => expect(calls.some((c) => c.url.endsWith("/state"))).toBe(true));
    const first = calls.find((c) => c.url.endsWith("/state"))!;
    expect(first.url).toBe(`/api/live/${LIVE}/state`);
    expect((first.body as { seq: number }).seq).toBe(5);
    expect((first.body as { device: string }).device).toBe("device-0001");
    useLive.setState({ slideId: "s2" });
    reportNow();
    await vi.waitFor(() => expect(calls.filter((c) => c.url.endsWith("/state")).length).toBe(2));
    const second = calls.filter((c) => c.url.endsWith("/state"))[1];
    expect((second.body as { seq: number; state: { slideId: string } }).seq).toBe(6);
    expect((second.body as { state: { slideId: string } }).state.slideId).toBe("s2");
  });
});
