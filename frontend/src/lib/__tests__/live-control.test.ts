import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/adapters/signin", () => ({
  getSignIn: async () => ({ token: async () => "t" }),
}));

type Pushed = {
  topic: string;
  onMessage: (m: { event: string; payload: Record<string, unknown> }) => void;
};
const channels = vi.hoisted(() => ({ open: [] as Pushed[] }));
vi.mock("@/adapters/live-channel", () => ({
  listen: (access: { topic: string }, h: Pushed) => {
    const entry = { topic: access.topic, onMessage: h.onMessage };
    channels.open.push(entry);
    return { close: () => channels.open.splice(channels.open.indexOf(entry), 1) };
  },
}));

import { setMeta } from "@/lib/library-api";
import { useLibrary, useLive } from "@/lib/store";
import { useAuthStore } from "@/lib/authStore";
import {
  BEAT_MS,
  START_RETRY_MS,
  endSession,
  justWatch,
  leave,
  present,
  takeControl,
  useControl,
} from "@/lib/live-control";
import { remoteStatus, useRemote } from "@/lib/remote-client";
import { REQUEST_TIMEOUT_MS, startLiveReporting } from "@/lib/live-report";
import { slotFor } from "@/lib/device";
import type { Gathering } from "@/lib/types";

const G = "11111111-1111-4111-8111-111111111111";
const LIVE = "22222222-2222-4222-8222-222222222222";

function gathering(): Gathering {
  return {
    id: G,
    name: "Sunday",
    setIds: ["a", "b"],
    is_live: false,
    live_started_at: null,
    createdAt: 0,
    updatedAt: 0,
  };
}

type Out = {
  id?: string;
  seq: number;
  state: Record<string, unknown>;
  control?: string;
  ended_at?: string | null;
  content?: string;
  held?: string[];
};

function liveOut(o: Out) {
  return {
    id: LIVE,
    set_id: G,
    workspace_id: "w",
    operator_id: null,
    projection_code: "screen",
    projection_url: "http://x/projection/screen",
    sheet_code: "sheet",
    sheet_url: "http://x/sheet/sheet",
    join_code: "join",
    join_url: "http://x/live/join",
    started_at: new Date().toISOString(),
    last_change_at: new Date().toISOString(),
    ended_at: null,
    screens: 0,
    held: ["computer"],
    control: "yes",
    content: "1:",
    channel: { kind: "local", path: "/api/live-channel", topic: "join-join" },
    ...o,
  };
}

let stopReporting: () => void = () => {};
let server: Out;
let startAnswer: string;
let offline: boolean;
let refuse: boolean;
let hang: boolean;
let gates: Record<string, Promise<void> | undefined>;
const calls: { method: string; url: string; body: Record<string, unknown> | undefined }[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  calls.length = 0;
  localStorage.clear();
  offline = false;
  refuse = false;
  hang = false;
  gates = {};
  startAnswer = "yes";
  server = { seq: 0, state: {} };
  setMeta.set(G, { version: 1, entryPairs: [["a", "entry-a"]], live: null });
  useLibrary.setState({ gatherings: { [G]: gathering() } });
  useLive.setState({ setId: "a", slideId: "s1", slideOcc: 0, blackout: false });
  useAuthStore.setState({ session: { user: { id: "u" } } as never, isLoading: false });
  stopReporting = startLiveReporting();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      if (gates[url]) await gates[url];
      if (offline) throw new TypeError("Failed to fetch");
      if (hang) {
        return new Promise((_, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted.", "AbortError")),
          ),
        );
      }
      if (url === `/api/sets/${G}/live`) {
        return Response.json(liveOut({ ...server, control: startAnswer }));
      }
      if (url.endsWith("/state") && refuse) {
        return Response.json(
          { detail: { message: "Another device took control" } },
          { status: 409 },
        );
      }
      if (url.endsWith("/state")) {
        server = { ...server, seq: server.seq + 1, state: body.state };
        return Response.json(liveOut(server));
      }
      if (url.endsWith("/end")) return Response.json(liveOut({ ...server, ended_at: "now" }));
      return Response.json(liveOut(server));
    }),
  );
});

afterEach(() => {
  stopReporting();
  leave();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setMeta.clear();
});

const puts = () => calls.filter((c) => c.url.endsWith("/state"));
const beats = () => calls.filter((c) => c.url.endsWith("/beat"));

async function settle(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
}

describe("presenting starts the Live session", () => {
  it("claims the computer slot with this device and sends the slide on screen", async () => {
    present(G, "computer");
    await settle();
    const start = calls.find((c) => c.url === `/api/sets/${G}/live`)!;
    expect(start.body).toMatchObject({ slot: "computer", take: false });
    expect(String(start.body!.device).length).toBeGreaterThanOrEqual(8);
    expect(useControl.getState()).toMatchObject({
      role: "control",
      liveId: LIVE,
      joinUrl: "http://x/live/join",
      sheetUrl: "http://x/sheet/sheet",
      projectionUrl: "http://x/projection/screen",
    });
    expect(useLibrary.getState().gatherings[G].is_live).toBe(true);
    await settle();
    expect(puts()[0].body).toMatchObject({ state: { setId: "a", slideId: "s1" } });
    expect(puts()[0].body!.device).toBe(start.body!.device);
  });

  it("does nothing on the server for a signed-out visitor", async () => {
    useAuthStore.setState({ session: null });
    present(G, "computer");
    await settle(BEAT_MS * 2);
    expect(calls).toEqual([]);
    expect(useControl.getState().role).toBe("off");
  });

  it("starts once the computer comes online, then sends its current slide", async () => {
    offline = true;
    present(G, "computer");
    await settle();
    expect(useControl.getState()).toMatchObject({ role: "starting", online: false });
    useLive.setState({ slideId: "s2" });
    offline = false;
    await settle(START_RETRY_MS);
    expect(useControl.getState()).toMatchObject({ role: "control", online: true });
    await settle();
    expect(puts().at(-1)!.body).toMatchObject({ state: { slideId: "s2" } });
  });

  it("joins a running session on the slide that is showing", async () => {
    server = { seq: 4, state: { setId: "b", slideId: "x9" } };
    present(G, "computer");
    await settle();
    expect(useLive.getState()).toMatchObject({ setId: "b", slideId: "x9" });
    expect(puts()).toEqual([]);
  });
});

describe("following the other controlling device", () => {
  it("adopts the phone's slide without sending it back", async () => {
    present(G, "computer");
    await settle();
    await settle();
    const sent = puts().length;
    server = { seq: server.seq + 1, state: { setId: "b", slideId: "p1" } };
    await settle(BEAT_MS);
    expect(useLive.getState()).toMatchObject({ setId: "b", slideId: "p1" });
    await settle(BEAT_MS * 2);
    expect(puts().length).toBe(sent);
  });

  it("does not adopt its own report coming back", async () => {
    present(G, "computer");
    await settle();
    await settle();
    useLive.getState().go("a", "s3");
    await settle();
    await settle(BEAT_MS);
    expect(useLive.getState().slideId).toBe("s3");
    expect(beats().length).toBeGreaterThan(0);
  });

  it("asks a second device, and takes control on request", async () => {
    startAnswer = "ask";
    server = { seq: 2, state: { setId: "a", slideId: "s1" } };
    present(G, "computer");
    await settle();
    expect(useControl.getState().role).toBe("ask");
    useLive.getState().go("a", "s2");
    await settle();
    expect(puts()).toEqual([]);
    await takeControl();
    const take = calls.find((c) => c.url.endsWith("/control"))!;
    expect(take.body).toMatchObject({ slot: "computer", take: true });
    expect(useControl.getState().role).toBe("control");
  });

  it("just watching follows the slides and sends nothing", async () => {
    startAnswer = "ask";
    present(G, "computer");
    await settle();
    justWatch();
    server = { seq: 7, state: { setId: "b", slideId: "w1" } };
    await settle(BEAT_MS);
    expect(useControl.getState().role).toBe("watch");
    expect(useLive.getState().slideId).toBe("w1");
    expect(puts()).toEqual([]);
  });

  it("losing the slot stops reporting and keeps following", async () => {
    present(G, "computer");
    await settle();
    await settle();
    const sent = puts().length;
    server = { seq: server.seq + 1, state: { setId: "b", slideId: "z" }, control: "no" };
    await settle(BEAT_MS);
    expect(useControl.getState().role).toBe("lost");
    expect(useLive.getState().slideId).toBe("z");
    useLive.getState().go("a", "s9");
    await settle();
    expect(puts().length).toBe(sent);
  });
});

describe("a lost connection", () => {
  it("the computer's slide wins when it comes back", async () => {
    present(G, "computer");
    await settle();
    await settle();
    offline = true;
    await settle(BEAT_MS);
    expect(useControl.getState().online).toBe(false);
    useLive.getState().go("a", "mine");
    server = { seq: server.seq + 5, state: { setId: "b", slideId: "phone" } };
    offline = false;
    await settle(BEAT_MS);
    await settle(BEAT_MS);
    expect(useControl.getState().online).toBe(true);
    expect(useLive.getState().slideId).toBe("mine");
    expect(puts().at(-1)!.body).toMatchObject({ state: { slideId: "mine" } });
  });

  it("a phone jumps to the current slide when it comes back", async () => {
    present(G, "phone");
    await settle();
    await settle();
    offline = true;
    await settle(BEAT_MS);
    expect(useControl.getState().online).toBe(false);
    server = { seq: server.seq + 3, state: { setId: "b", slideId: "computer" } };
    offline = false;
    await settle(BEAT_MS);
    expect(useLive.getState().slideId).toBe("computer");
  });
});

describe("round 2: the computer's slide wins, stale taps do not", () => {
  it("reopening Present offline keeps the computer's slide when the connection returns", async () => {
    present(G, "computer");
    await settle();
    await settle();
    expect(server.state).toMatchObject({ slideId: "s1" });
    offline = true;
    leave();
    present(G, "computer");
    await settle();
    expect(useControl.getState()).toMatchObject({ role: "starting", online: false });
    useLive.getState().go("a", "mine");
    offline = false;
    await settle(START_RETRY_MS);
    await settle();
    expect(useControl.getState()).toMatchObject({ role: "control", online: true });
    expect(useLive.getState().slideId).toBe("mine");
    expect(server.state).toMatchObject({ slideId: "mine" });
  });

  it("a phone's tap made as the connection dropped is not replayed over the computer", async () => {
    present(G, "phone");
    await settle();
    await settle();
    offline = true;
    useLive.getState().go("a", "tap");
    await settle(BEAT_MS);
    expect(useControl.getState().online).toBe(false);
    server = { seq: server.seq + 5, state: { setId: "b", slideId: "computer" } };
    offline = false;
    await settle(BEAT_MS * 4);
    expect(useControl.getState().online).toBe(true);
    expect(server.state).toMatchObject({ slideId: "computer" });
    expect(useLive.getState().slideId).toBe("computer");
    expect(
      puts().filter(
        (c) => c.body!.state && (c.body!.state as { slideId?: string }).slideId === "tap",
      ).length,
    ).toBeLessThanOrEqual(1);
  });

  it("a computer refused its slide, then told it lost control, goes back to the session's slide", async () => {
    present(G, "computer");
    await settle();
    await settle();
    refuse = true;
    server = { ...server, control: "no" };
    useLive.getState().go("a", "s9");
    await settle();
    expect(useControl.getState().role).toBe("lost");
    await settle(BEAT_MS);
    expect(useLive.getState().slideId).toBe("s1");
  });
});

describe("round 3: changes reach a controlling device at once", () => {
  const push = (event: string, payload: Record<string, unknown> = {}) =>
    channels.open.forEach((c) => c.onMessage({ event, payload }));

  it("listens to the session's channel while controlling, and stops on leaving", async () => {
    present(G, "phone");
    await settle();
    expect(channels.open.map((c) => c.topic)).toEqual(["join-join"]);
    leave();
    expect(channels.open).toEqual([]);
  });

  it("a slide change pushed by the session is followed at once, before the next beat", async () => {
    present(G, "phone");
    await settle();
    await settle();
    push("state", { seq: server.seq + 1, state: { setId: "b", slideId: "pushed" } });
    await settle();
    expect(useLive.getState()).toMatchObject({ setId: "b", slideId: "pushed" });
  });

  it("an Item change pushed by the session reloads the library at once, without moving the slide", async () => {
    const refresh = vi.fn(async () => {});
    const whole = vi.fn(async () => {});
    useLibrary.setState({ refreshWorkspace: refresh, refreshLibrary: whole });
    present(G, "phone");
    await settle();
    push("content");
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(useLive.getState().slideId).toBe("s1");
    server = { ...server, content: "2:" };
    await settle(BEAT_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(whole).not.toHaveBeenCalled();
  });

  it("an end pushed by the session stops controlling at once", async () => {
    present(G, "phone");
    await settle();
    push("ended");
    await settle();
    expect(useControl.getState().role).toBe("ended");
  });

  it("the first slide report goes out without first asking the server for its number", async () => {
    const fresh = "33333333-3333-4333-8333-333333333333";
    server = { id: fresh, seq: 0, state: {} };
    present(G, "computer");
    await settle();
    await settle();
    const firstPut = calls.findIndex((c) => c.url === `/api/live/${fresh}/state`);
    expect(firstPut).toBeGreaterThan(-1);
    expect(
      calls.slice(0, firstPut).some((c) => c.method === "GET" && c.url === `/api/live/${fresh}`),
    ).toBe(false);
  });
});

describe("round 4: the connection flag without a session", () => {
  it("a signed-out visitor is marked online again when the connection returns", async () => {
    useAuthStore.setState({ session: null });
    present(G, "computer");
    window.dispatchEvent(new Event("offline"));
    expect(useControl.getState().online).toBe(false);
    window.dispatchEvent(new Event("online"));
    expect(useControl.getState().online).toBe(true);
  });
});

describe("round 2: requests that hang or fail", () => {
  it("a beat that hangs counts as offline after the timeout", async () => {
    present(G, "computer");
    await settle();
    await settle();
    hang = true;
    await settle(BEAT_MS + REQUEST_TIMEOUT_MS + 100);
    expect(useControl.getState().online).toBe(false);
  });

  it("a slide report that hangs is sent again once the connection works", async () => {
    present(G, "computer");
    await settle();
    await settle();
    hang = true;
    useLive.getState().go("a", "s5");
    await settle(REQUEST_TIMEOUT_MS + 100);
    hang = false;
    await settle(BEAT_MS * 4);
    expect(server.state).toMatchObject({ slideId: "s5" });
  });

  it("a failed library reload after a Set change is caught", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    const refresh = vi.fn(async () => {
      throw new Error("offline");
    });
    useLibrary.setState({ refreshWorkspace: refresh });
    present(G, "computer");
    await settle();
    await settle(BEAT_MS);
    server = { ...server, content: "2:" };
    await settle(BEAT_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    await new Promise((r) => setTimeout(r, 20));
    process.off("unhandledRejection", onUnhandled);
    expect(unhandled).toEqual([]);
  });
});

describe("Set changes and the end", () => {
  it("reloads the library when the Set or its Items change", async () => {
    const refresh = vi.fn(async () => {});
    useLibrary.setState({ refreshWorkspace: refresh });
    present(G, "computer");
    await settle();
    await settle(BEAT_MS);
    expect(refresh).not.toHaveBeenCalled();
    server = { ...server, content: "2:" };
    await settle(BEAT_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(useLive.getState().slideId).toBe("s1");
  });

  it("ending the session marks the Set as no longer live", async () => {
    present(G, "computer");
    await settle();
    await endSession();
    expect(calls.some((c) => c.url === `/api/live/${LIVE}/end`)).toBe(true);
    expect(useControl.getState().role).toBe("ended");
    expect(useLibrary.getState().gatherings[G].is_live).toBe(false);
  });

  it("an end seen by the beat (another device, or four hours) stops controlling", async () => {
    present(G, "phone");
    await settle();
    server = { ...server, ended_at: "now" };
    await settle(BEAT_MS);
    expect(useControl.getState()).toMatchObject({
      role: "ended",
      sheetUrl: null,
      projectionUrl: null,
    });
  });
});

describe("slots and the phone remote", () => {
  it("a phone or tablet takes the phone slot, whatever its layout; a computer the computer slot", () => {
    expect(slotFor(false)).toBe("computer");
    expect(slotFor(true)).toBe("phone");
  });

  it("a phone goes straight to the controls when a computer is presenting", () => {
    expect(
      remoteStatus(
        { role: "control", held: ["computer", "phone"], screens: 0 },
        "connecting",
        false,
      ),
    ).toBe("connected");
    expect(
      remoteStatus({ role: "control", held: ["phone"], screens: 0 }, "connecting", false),
    ).toBe("waiting");
    expect(remoteStatus({ role: "control", held: ["phone"], screens: 1 }, "waiting", false)).toBe(
      "connected",
    );
    expect(remoteStatus({ role: "ended", held: [], screens: 0 }, "connected", false)).toBe("idle");
  });
});

describe("leaving the phone remote", () => {
  const releases = () => calls.filter((c) => c.url === `/api/live/${LIVE}/release`);

  it("frees the phone's place on the server at once", async () => {
    useRemote.getState().start(G);
    await settle();
    const start = calls.find((c) => c.url === `/api/sets/${G}/live`)!;
    expect(start.body).toMatchObject({ slot: "phone" });
    useRemote.getState().stop();
    await settle();
    expect(releases()).toHaveLength(1);
    expect(releases()[0]).toMatchObject({ method: "POST", body: { device: start.body!.device } });
    expect(useControl.getState().role).toBe("off");
    await settle(BEAT_MS * 3);
    expect(beats().length).toBe(0);
  });

  it("leaves at once even when the server cannot be reached", async () => {
    useRemote.getState().start(G);
    await settle();
    offline = true;
    useRemote.getState().stop();
    expect(useControl.getState().role).toBe("off");
    expect(useRemote.getState().status).toBe("idle");
    await settle(BEAT_MS * 3);
    expect(releases()).toHaveLength(1);
  });

  it("a release still on its way is answered before the next claim is sent", async () => {
    useRemote.getState().start(G);
    await settle();
    let answer!: () => void;
    gates[`/api/live/${LIVE}/release`] = new Promise((r) => (answer = r));
    useRemote.getState().stop();
    useRemote.getState().start(G);
    await settle(1000);
    const order = () =>
      calls.filter((c) => c.method === "POST" && !c.url.endsWith("/beat")).map((c) => c.url);
    expect(order()).toEqual([`/api/sets/${G}/live`, `/api/live/${LIVE}/release`]);
    answer();
    await settle();
    expect(order()).toEqual([
      `/api/sets/${G}/live`,
      `/api/live/${LIVE}/release`,
      `/api/sets/${G}/live`,
    ]);
    expect(useControl.getState().role).toBe("control");
  });

  it("Cancel before the start has answered frees the place once it answers", async () => {
    let answer!: () => void;
    gates[`/api/sets/${G}/live`] = new Promise((r) => (answer = r));
    useRemote.getState().start(G);
    await settle();
    const device = calls.find((c) => c.url === `/api/sets/${G}/live`)!.body!.device;
    useRemote.getState().stop();
    await settle();
    expect(releases()).toHaveLength(0);
    answer();
    await settle();
    expect(releases()).toHaveLength(1);
    expect(releases()[0].body).toEqual({ device });
    expect(useControl.getState().role).toBe("off");
    await settle(BEAT_MS * 3);
    expect(beats()).toHaveLength(0);
  });

  it("a computer leaving Present sends nothing", async () => {
    present(G, "computer");
    await settle();
    leave();
    await settle(BEAT_MS * 3);
    expect(releases()).toHaveLength(0);
  });
});
