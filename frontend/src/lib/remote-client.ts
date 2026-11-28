import { create } from "zustand";
import { ApiError, get } from "@/api/client";
import type { LiveOut } from "@/api/types";
import { liveSessionOf, useLibrary, useLive } from "./store";
import { isLiveNow } from "./live-session";
import { hapticRhythm } from "./haptics";
import { preferOperatorGathering, reportNow } from "./live-report";

export type RemoteStatus = "idle" | "connecting" | "waiting" | "connected" | "denied";

interface RemoteStore {
  status: RemoteStatus;
  screens: number;
  screensKnown: boolean;
  reconnecting: boolean;
  slug: string | null;
  screenUrl: string | null;
  gatheringId: string | null;
  start: (gatheringId: string, slug?: string | null) => void;
  proceed: () => void;
  stop: () => void;
}

const POLL_MS = 3000;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let runId = 0;
let goneSince: number | null = null;
let failures = 0;

function clearPoll() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
}

async function ensureSession(gatheringId: string): Promise<LiveOut | null> {
  const lib = useLibrary.getState();
  const g = lib.gatherings[gatheringId];
  let session = liveSessionOf(gatheringId);
  if (!session || !g || !isLiveNow(g)) {
    await lib.goLive(gatheringId);
    session = liveSessionOf(gatheringId);
  }
  if (!session) return null;
  return get<LiveOut>(`/live/${session.id}`);
}

function applyScreens(live: LiveOut) {
  const s = useRemote.getState();
  if (live.ended_at) {
    useRemote.getState().stop();
    return;
  }
  if (live.screens === null || live.screens === undefined) {
    useRemote.setState({ screensKnown: false, reconnecting: false });
    if (s.status === "connecting") useRemote.setState({ status: "waiting" });
    return;
  }
  const n = live.screens;
  if (n > 0) {
    goneSince = null;
    if (s.status !== "connected") hapticRhythm("connect");
    useRemote.setState({
      screens: n,
      screensKnown: true,
      status: "connected",
      reconnecting: false,
    });
  } else if (s.status === "connected") {
    goneSince ??= Date.now();
    useRemote.setState({ screens: 0, screensKnown: true, reconnecting: false });
    if (Date.now() - goneSince >= 4000) {
      goneSince = null;
      hapticRhythm("disconnect");
      useRemote.setState({ status: "waiting" });
    }
  } else {
    useRemote.setState({ screens: 0, screensKnown: true, status: "waiting", reconnecting: false });
  }
}

function poll(id: number, liveId: string) {
  clearPoll();
  pollTimer = setTimeout(async () => {
    if (id !== runId) return;
    if (typeof document !== "undefined" && document.hidden) return poll(id, liveId);
    try {
      const live = await get<LiveOut>(`/live/${liveId}`);
      if (id !== runId) return;
      failures = 0;
      applyScreens(live);
    } catch (e) {
      if (id !== runId) return;
      if (e instanceof ApiError && (e.status === 404 || e.status === 410)) {
        useRemote.getState().stop();
        return;
      }
      failures += 1;
      if (failures >= 2) useRemote.setState({ reconnecting: true });
    }
    if (id === runId && useRemote.getState().status !== "idle") poll(id, liveId);
  }, POLL_MS);
}

export const useRemote = create<RemoteStore>((set, get) => ({
  status: "idle",
  screens: 0,
  screensKnown: true,
  reconnecting: false,
  slug: null,
  screenUrl: null,
  gatheringId: null,
  start: (gatheringId) => {
    const cur = get();
    if (cur.status !== "idle" && cur.status !== "denied" && cur.gatheringId === gatheringId) return;
    clearPoll();
    const id = ++runId;
    const live = useLive.getState();
    const g = useLibrary.getState().gatherings[gatheringId];
    if (live.setId && !g?.setIds.includes(live.setId)) {
      live.setLive({ setId: null, slideId: null, slideOcc: 0, blackout: false, clear: false });
    }
    goneSince = null;
    failures = 0;
    set({
      status: "connecting",
      screens: 0,
      screensKnown: true,
      reconnecting: false,
      gatheringId,
    });
    preferOperatorGathering(gatheringId);
    void ensureSession(gatheringId)
      .then((session) => {
        if (id !== runId) return;
        if (!session) {
          set({ status: "denied" });
          return;
        }
        set({ slug: session.screen_code, screenUrl: session.screen_url });
        reportNow(true);
        applyScreens(session);
        poll(id, session.id);
      })
      .catch(() => {
        if (id === runId) set({ status: "denied" });
      });
  },
  proceed: () => {
    if (get().status === "waiting") set({ status: "connected" });
  },
  stop: () => {
    const wasConnected = get().status === "connected";
    runId += 1;
    clearPoll();
    preferOperatorGathering(null);
    set({ status: "idle", screens: 0, reconnecting: false });
    if (wasConnected) hapticRhythm("disconnect");
  },
}));
