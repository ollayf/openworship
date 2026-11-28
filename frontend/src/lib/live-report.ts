import { ApiError, get, put } from "@/api/client";
import type { LiveOut } from "@/api/types";
import { setMeta } from "./library-api";
import { liveSessionOf, useLibrary, useLive } from "./store";
import { isLiveNow } from "./live-session";
import type { LiveState } from "./types";

const SEQ_KEY = "ow-live-seq-v1";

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

const seeded = new Map<string, number>();
let preferred: string | null = null;
let inFlight = false;
let queued: { liveId: string; state: Record<string, unknown> } | null = null;
let lastSent = "";
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;

export function preferOperatorGathering(gatheringId: string | null) {
  preferred = gatheringId;
}

export function operatorTarget(live: Pick<LiveState, "setId">): {
  gatheringId: string;
  liveId: string;
} | null {
  if (!live.setId) return null;
  const { gatherings } = useLibrary.getState();
  const candidates: { gid: string; liveId: string; started: number }[] = [];
  for (const g of Object.values(gatherings)) {
    if (!isLiveNow(g) || !g.setIds.includes(live.setId)) continue;
    const session = liveSessionOf(g.id);
    if (!session) continue;
    candidates.push({ gid: g.id, liveId: session.id, started: Date.parse(session.started_at) });
  }
  if (!candidates.length) return null;
  const pick =
    candidates.find((c) => c.gid === preferred) ??
    candidates.sort((a, b) => b.started - a.started)[0];
  return { gatheringId: pick.gid, liveId: pick.liveId };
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

async function nextSeq(liveId: string): Promise<number> {
  let base = seeded.get(liveId);
  if (base === undefined) {
    const stored = readSeqs()[liveId] ?? 0;
    let server = 0;
    try {
      server = (await get<LiveOut>(`/live/${liveId}`)).seq;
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
  try {
    const seq = await nextSeq(job.liveId);
    const out = await put<LiveOut>(`/live/${job.liveId}/state`, { seq, state: job.state });
    if (out.seq > seq) {
      seeded.set(job.liveId, out.seq);
      writeSeq(job.liveId, out.seq);
    }
    failures = 0;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 410 || e.status === 404)) {
      void useLibrary.getState().refreshLiveState();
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
  const live = useLive.getState();
  const target = operatorTarget(live);
  if (!target) return;
  const state = apiState(live, target.gatheringId);
  const key = target.liveId + JSON.stringify(state);
  if (!force && key === lastSent) return;
  lastSent = key;
  queued = { liveId: target.liveId, state };
  queueMicrotask(() => void pump());
}

let started = false;

export function startLiveReporting(): () => void {
  if (started || typeof window === "undefined") return () => {};
  started = true;
  const offLive = useLive.subscribe(() => reportNow());
  const offLib = useLibrary.subscribe((s, prev) => {
    if (s.gatherings !== prev.gatherings) reportNow();
  });
  const onOnline = () => {
    failures = 0;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    if (queued) void pump();
    else reportNow(true);
  };
  window.addEventListener("online", onOnline);
  return () => {
    started = false;
    offLive();
    offLib();
    window.removeEventListener("online", onOnline);
  };
}
