import { create } from "zustand";
import { ApiError, post } from "@/api/client";
import {
  listen,
  type ChannelAccess,
  type ChannelMessage,
  type Listener,
} from "@/adapters/live-channel";
import type { LiveOut } from "@/api/types";
import { useAuthStore } from "./authStore";
import { deviceId, type Slot } from "./device";
import { startLive } from "./library-api";
import {
  adoptState,
  dropQueuedReports,
  fromApiState,
  reportNow,
  reportPending,
  retryReportsNow,
  sameSlide,
  seedSeq,
  setReportTarget,
  timed,
} from "./live-report";
import { useLibrary, useLive } from "./store";

export type ControlRole = "off" | "starting" | "control" | "ask" | "watch" | "lost" | "ended";

export interface ControlState {
  gatheringId: string | null;
  slot: Slot;
  role: ControlRole;
  online: boolean;
  liveId: string | null;
  joinUrl: string | null;
  projectionUrl: string | null;
  sheetUrl: string | null;
  screens: number | null;
  held: Slot[];
}

export const BEAT_MS = 1500;
export const START_RETRY_MS = 5000;
const CONTENT_CHANNEL = "ow-content";

const IDLE: ControlState = {
  gatheringId: null,
  slot: "computer",
  role: "off",
  online: true,
  liveId: null,
  joinUrl: null,
  projectionUrl: null,
  sheetUrl: null,
  screens: null,
  held: [],
};

export const useControl = create<ControlState>(() => ({ ...IDLE }));

let run = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastSeq = -1;
let lastContent: string | null = null;
let failures = 0;
let refreshing = false;
let startFailed = false;
let pushes: { topic: string; listener: Listener } | null = null;
let listening = false;
let releasing: Promise<void> = Promise.resolve();
let starting: Promise<LiveOut | null> | null = null;

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

function signedIn() {
  return !!useAuthStore.getState().session;
}

function controlling() {
  const s = useControl.getState();
  return s.role === "control" && !!s.liveId && !!s.gatheringId;
}

setReportTarget(
  () => {
    const s = useControl.getState();
    if (!controlling()) return null;
    return { liveId: s.liveId!, gatheringId: s.gatheringId!, device: deviceId() };
  },
  {
    reported: (out) => {
      lastSeq = Math.max(lastSeq, out.seq);
    },
    refused: (liveId) => {
      const s = useControl.getState();
      if (s.liveId === liveId && s.role === "control") loseControl();
    },
    offline: () => {
      setOnline(false, run);
      return useControl.getState().slot === "computer" ? "retry" : "drop";
    },
  },
);

function loseControl() {
  lastSeq = -1;
  dropQueuedReports();
  useControl.setState({ role: "lost" });
}

function inSet(state: { setId: string | null }, gatheringId: string) {
  const g = useLibrary.getState().gatherings[gatheringId];
  return !state.setId || !!g?.setIds.includes(state.setId);
}

function adoptFrom(out: Pick<LiveOut, "seq" | "state">) {
  lastSeq = Math.max(lastSeq, out.seq);
  if (!out.state.setId && !out.state.slideId) return;
  const next = fromApiState(out.state as Record<string, unknown>);
  if (sameSlide(useLive.getState(), next)) return;
  adoptState(next);
}

function setOnline(online: boolean, id: number) {
  if (id !== run) return;
  const was = useControl.getState().online;
  if (was === online) return;
  useControl.setState({ online });
}

function broadcastContent() {
  try {
    new BroadcastChannel(CONTENT_CHANNEL).postMessage(Date.now());
  } catch {}
}

async function refreshContent() {
  if (refreshing) return;
  refreshing = true;
  try {
    await useLibrary.getState().refreshWorkspace();
    broadcastContent();
  } catch {
  } finally {
    refreshing = false;
  }
}

function stopPushes() {
  pushes?.listener.close();
  pushes = null;
}

function onPush(m: ChannelMessage, id: number) {
  const s = useControl.getState();
  if (id !== run || !s.gatheringId || !s.liveId) return;
  if (m.event === "ended") {
    endHere(s.gatheringId);
  } else if (m.event === "content") {
    lastContent = null;
    void refreshContent();
  } else if (m.event === "state" && s.online) {
    const seq = Number(m.payload.seq ?? 0);
    if (seq > lastSeq && !reportPending()) {
      adoptFrom({ seq, state: (m.payload.state ?? {}) as LiveOut["state"] });
    }
  }
}

function listenForPushes(out: LiveOut) {
  const access = out.channel as ChannelAccess | null | undefined;
  if (!access || out.ended_at || pushes?.topic === access.topic) return;
  stopPushes();
  const id = run;
  pushes = { topic: access.topic, listener: listen(access, { onMessage: (m) => onPush(m, id) }) };
}

function adoptSession(out: LiveOut, gatheringId: string) {
  seedSeq(out.id, out.seq);
  listenForPushes(out);
  useLibrary.getState().markLive(gatheringId, out.ended_at ? null : out);
  useControl.setState({
    liveId: out.id,
    joinUrl: out.join_url,
    projectionUrl: out.projection_url,
    sheetUrl: out.sheet_url,
    screens: out.screens ?? null,
    held: out.held ?? [],
  });
}

function schedule(id: number, ms: number, fn: () => void) {
  clearTimer();
  timer = setTimeout(() => {
    if (id === run) fn();
  }, ms);
}

async function beat(id: number) {
  const s = useControl.getState();
  if (id !== run || !s.liveId || !s.gatheringId) return;
  const liveId = s.liveId;
  const gatheringId = s.gatheringId;
  const wasOnline = s.online;
  try {
    const out = await timed((signal) =>
      post<LiveOut>(`/live/${liveId}/beat`, { device: deviceId() }, { signal }),
    );
    if (id !== run) return;
    failures = 0;
    setOnline(true, id);
    if (out.ended_at) {
      endHere(gatheringId);
      return;
    }
    adoptSession(out, gatheringId);
    let role = useControl.getState().role;
    if (role === "control" && out.control === "no") {
      role = "lost";
      loseControl();
    }
    if (role === "control" && !wasOnline && s.slot === "computer") {
      lastSeq = Math.max(lastSeq, out.seq);
      retryReportsNow();
      reportNow(true);
    } else if (role === "control" && !wasOnline) {
      dropQueuedReports();
      lastSeq = -1;
      adoptFrom(out);
    } else if (out.seq > lastSeq && !reportPending()) {
      adoptFrom(out);
    }
    if (out.content && lastContent !== null && out.content !== lastContent) {
      void refreshContent();
    }
    if (out.content) lastContent = out.content;
  } catch (e) {
    if (id !== run) return;
    if (e instanceof ApiError && (e.status === 404 || e.status === 410)) {
      endHere(gatheringId);
      return;
    }
    failures += 1;
    if (failures >= 2 || !(e instanceof ApiError) || e.status === 0) setOnline(false, id);
  }
  schedule(id, BEAT_MS, () => void beat(id));
}

function endHere(gatheringId: string) {
  clearTimer();
  stopPushes();
  dropQueuedReports();
  useLibrary.getState().markLive(gatheringId, null);
  useControl.setState({
    role: "ended",
    liveId: null,
    joinUrl: null,
    projectionUrl: null,
    sheetUrl: null,
    held: [],
  });
}

async function start(id: number, take = false) {
  await releasing;
  const s = useControl.getState();
  if (id !== run || !s.gatheringId) return;
  const gatheringId = s.gatheringId;
  try {
    const request = startLive(gatheringId, { device: deviceId(), slot: s.slot, take });
    starting = request.catch(() => null);
    const out = await request;
    if (id !== run) return;
    failures = 0;
    setOnline(true, id);
    adoptSession(out, gatheringId);
    lastContent = out.content ?? null;
    if (out.control === "ask") {
      lastSeq = -1;
      useControl.setState({ role: "ask" });
      adoptFrom(out);
    } else {
      useControl.setState({ role: "control" });
      const live = useLive.getState();
      const presentedOffline = startFailed && s.slot === "computer" && !!live.setId;
      if ((out.seq === 0 || presentedOffline) && inSet(live, gatheringId)) {
        lastSeq = out.seq;
        reportNow(true);
      } else {
        lastSeq = -1;
        adoptFrom(out);
      }
    }
    schedule(id, BEAT_MS, () => void beat(id));
  } catch (e) {
    if (id !== run) return;
    if (e instanceof ApiError && e.status !== 0 && e.status < 500) {
      useControl.setState({ role: "off" });
      return;
    }
    startFailed = true;
    setOnline(false, id);
    schedule(id, START_RETRY_MS, () => void start(id, take));
  }
}

function listenOnline() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("online", () => {
    const { role } = useControl.getState();
    if (role === "off" || role === "ended") useControl.setState({ online: true });
    wake();
  });
  window.addEventListener("offline", () => useControl.setState({ online: false }));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) wake();
  });
}

function wake() {
  const s = useControl.getState();
  const id = run;
  if (s.role === "starting") void start(id);
  else if (s.liveId && ["control", "ask", "watch", "lost"].includes(s.role)) void beat(id);
}

export function present(gatheringId: string, slot: Slot) {
  listenOnline();
  const s = useControl.getState();
  if (s.gatheringId === gatheringId && s.slot === slot && s.role !== "off" && s.role !== "ended") {
    return;
  }
  const id = ++run;
  clearTimer();
  stopPushes();
  dropQueuedReports();
  lastSeq = -1;
  lastContent = null;
  failures = 0;
  startFailed = false;
  if (!signedIn()) {
    useControl.setState({ ...IDLE, gatheringId, slot });
    return;
  }
  useControl.setState({
    ...IDLE,
    gatheringId,
    slot,
    role: "starting",
    online: typeof navigator === "undefined" ? true : navigator.onLine !== false,
  });
  void start(id);
}

export function startAgain() {
  const s = useControl.getState();
  if (!s.gatheringId) return;
  const { gatheringId, slot } = s;
  useControl.setState({ role: "off" });
  present(gatheringId, slot);
}

export async function takeControl() {
  const s = useControl.getState();
  if (!s.liveId) return;
  const id = run;
  try {
    const out = await post<LiveOut>(`/live/${s.liveId}/control`, {
      device: deviceId(),
      slot: s.slot,
      take: true,
    });
    if (id !== run) return;
    adoptSession(out, s.gatheringId!);
    useControl.setState({ role: "control" });
    lastSeq = -1;
    adoptFrom(out);
    schedule(id, BEAT_MS, () => void beat(id));
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 410)) endHere(s.gatheringId!);
    else setOnline(false, id);
  }
}

export function justWatch() {
  const id = run;
  useControl.setState({ role: "watch" });
  schedule(id, 0, () => void beat(id));
}

export function leave() {
  run += 1;
  starting = null;
  clearTimer();
  stopPushes();
  dropQueuedReports();
  useControl.setState({ ...IDLE });
}

export function release() {
  const { liveId } = useControl.getState();
  const pending = liveId ? null : starting;
  if (liveId || pending) {
    const device = deviceId();
    const before = releasing;
    releasing = (async () => {
      await before;
      const id = liveId ?? (await pending)?.id;
      if (!id) return;
      await timed((signal) => post(`/live/${id}/release`, { device }, { signal })).catch(() => {});
    })();
  }
  leave();
}

export async function endSession(): Promise<void> {
  const s = useControl.getState();
  const gatheringId = s.gatheringId;
  if (!gatheringId) return;
  if (s.liveId) {
    try {
      await timed((signal) => post<LiveOut>(`/live/${s.liveId}/end`, undefined, { signal }));
    } catch (e) {
      if (!(e instanceof ApiError && (e.status === 404 || e.status === 410))) throw e;
    }
  }
  run += 1;
  endHere(gatheringId);
}

export function listenForContent(onChange: () => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const ch = new BroadcastChannel(CONTENT_CHANNEL);
  ch.addEventListener("message", () => onChange());
  return () => ch.close();
}

export function canDrive(s: Pick<ControlState, "role">): boolean {
  return s.role !== "ask" && s.role !== "watch" && s.role !== "lost";
}
