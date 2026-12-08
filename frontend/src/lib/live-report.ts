import { ApiError, get, put } from "@/api/client";
import type { LiveOut } from "@/api/types";
import { setMeta } from "./library-api";
import { useLibrary, useLive } from "./store";
import type { LiveState } from "./types";

const SEQ_KEY = "ow-live-seq-v1";
export const REQUEST_TIMEOUT_MS = 5000;

function readSeqs(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(SEQ_KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

function writeSeq(liveId: string, seq: number) {
  try {
    const all = readSeqs();
    all[liveId] = seq;
    const keep = Object.entries(all).slice(-20);
    localStorage.setItem(SEQ_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {}
}

export type ReportTarget = { liveId: string; gatheringId: string; device: string };

type ReportHooks = {
  reported?: (out: LiveOut) => void;
  refused?: (liveId: string) => void;
  offline?: () => "retry" | "drop";
};

export async function timed<T>(call: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctl = new AbortController();
  const timeout = setTimeout(() => ctl.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await call(ctl.signal);
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new ApiError(0, null);
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}

const seeded = new Map<string, number>();
let targetOf: () => ReportTarget | null = () => null;
let hooks: ReportHooks = {};
let inFlight = false;
let adopting = false;
let queued: { target: ReportTarget; state: Record<string, unknown> } | null = null;
let lastSent = "";
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;

export function setReportTarget(fn: () => ReportTarget | null, h: ReportHooks = {}) {
  targetOf = fn;
  hooks = h;
}

export function operatorTarget(live: Pick<LiveState, "setId">): ReportTarget | null {
  const target = targetOf();
  if (!target) return null;
  const g = useLibrary.getState().gatherings[target.gatheringId];
  if (!g) return null;
  if (live.setId && !g.setIds.includes(live.setId)) return null;
  return target;
}

export function apiState(live: LiveState, gatheringId: string): Record<string, unknown> {
  const g = useLibrary.getState().gatherings[gatheringId];
  const out: Record<string, unknown> = {
    setId: live.setId,
    slideId: live.slideId,
    slideOcc: live.slideOcc ?? 0,
    blackout: !!live.blackout,
    clear: !!live.clear,
  };
  if (g && live.setId) {
    const pair = setMeta.get(gatheringId)?.entryPairs.find(([itemId]) => itemId === live.setId);
    if (pair) out.entryId = pair[1];
  }
  if (live.blackoutFadeMs !== undefined) out.blackoutFadeMs = live.blackoutFadeMs;
  if (live.videoCmd) {
    out.videoCmd = {
      action: live.videoCmd.action,
      nonce: live.videoCmd.nonce,
      ...(live.videoCmd.seekTo !== undefined ? { seekTo: live.videoCmd.seekTo } : {}),
    };
  }
  if (live.videoEnded !== undefined) out.videoEnded = live.videoEnded;
  if (live.refresh !== undefined) out.refresh = live.refresh;
  return out;
}

export function fromApiState(state: Record<string, unknown> | null | undefined): LiveState {
  const s = (state ?? {}) as Partial<LiveState>;
  return {
    setId: s.setId ?? null,
    slideId: s.slideId ?? null,
    slideOcc: s.slideOcc ?? 0,
    blackout: !!s.blackout,
    clear: !!s.clear,
    blackoutFadeMs: s.blackoutFadeMs ?? 0,
    videoCmd: s.videoCmd ?? { action: "pause", nonce: 0 },
    videoEnded: s.videoEnded ?? false,
    ...(s.refresh !== undefined ? { refresh: s.refresh } : {}),
  };
}

export function sameSlide(a: Partial<LiveState>, b: Partial<LiveState>): boolean {
  return (
    (a.setId ?? null) === (b.setId ?? null) &&
    (a.slideId ?? null) === (b.slideId ?? null) &&
    (a.slideOcc ?? 0) === (b.slideOcc ?? 0) &&
    !!a.blackout === !!b.blackout &&
    !!a.clear === !!b.clear &&
    (a.videoCmd?.nonce ?? 0) === (b.videoCmd?.nonce ?? 0)
  );
}

function keyOf(target: ReportTarget, state: Record<string, unknown>) {
  return target.liveId + JSON.stringify(state);
}

export function adoptState(state: LiveState) {
  adopting = true;
  try {
    useLive.getState().setLive(state);
  } finally {
    adopting = false;
  }
  const live = useLive.getState();
  const target = operatorTarget(live);
  if (target) lastSent = keyOf(target, apiState(live, target.gatheringId));
}

export function seedSeq(liveId: string, seq: number) {
  if ((seeded.get(liveId) ?? -1) < seq) seeded.set(liveId, seq);
}

export function reportPending(): boolean {
  return inFlight || !!queued;
}

async function nextSeq(liveId: string): Promise<number> {
  let base = seeded.get(liveId);
  if (base === undefined) {
    const stored = readSeqs()[liveId] ?? 0;
    let server = 0;
    try {
      server = (await timed((signal) => get<LiveOut>(`/live/${liveId}`, { signal }))).seq;
    } catch {}
    base = Math.max(stored, server);
  }
  const seq = base + 1;
  seeded.set(liveId, seq);
  writeSeq(liveId, seq);
  return seq;
}

async function pump(): Promise<void> {
  if (inFlight || !queued) return;
  const job = queued;
  queued = null;
  inFlight = true;
  const liveId = job.target.liveId;
  try {
    const seq = await nextSeq(liveId);
    const out = await timed((signal) =>
      put<LiveOut>(
        `/live/${liveId}/state`,
        { seq, state: job.state, device: job.target.device },
        { signal },
      ),
    );
    if (out.seq > seq) {
      seeded.set(liveId, out.seq);
      writeSeq(liveId, out.seq);
    }
    failures = 0;
    hooks.reported?.(out);
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      hooks.refused?.(liveId);
    } else if (e instanceof ApiError && (e.status === 410 || e.status === 404)) {
      void useLibrary.getState().refreshLiveState();
    } else if (e instanceof ApiError && e.status === 0 && hooks.offline?.() === "drop") {
      failures = 0;
    } else if (e instanceof ApiError && e.status !== 422) {
      if (!queued) queued = job;
      failures += 1;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = setTimeout(
        () => {
          retryTimer = null;
          void pump();
        },
        Math.min(30_000, 1000 * 2 ** Math.min(failures, 5)),
      );
    }
  } finally {
    inFlight = false;
  }
  if (queued && !retryTimer) void pump();
}

export function reportNow(force = false) {
  if (adopting) return;
  const live = useLive.getState();
  const target = operatorTarget(live);
  if (!target) return;
  const state = apiState(live, target.gatheringId);
  const key = keyOf(target, state);
  if (!force && key === lastSent) return;
  lastSent = key;
  queued = { target, state };
  queueMicrotask(() => void pump());
}

export function retryReportsNow() {
  failures = 0;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (queued) void pump();
}

export function dropQueuedReports() {
  queued = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}

let started = false;

export function startLiveReporting(): () => void {
  if (started || typeof window === "undefined") return () => {};
  started = true;
  const offLive = useLive.subscribe(() => reportNow());
  const offLib = useLibrary.subscribe((s, prev) => {
    if (s.gatherings !== prev.gatherings) reportNow();
  });
  return () => {
    started = false;
    offLive();
    offLib();
  };
}
