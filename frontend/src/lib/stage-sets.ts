import { useLibrary, useLive } from "./store";
import type { Gathering, Set as PhytoSet } from "./types";

export const STAGE_SETS_CHANNEL = "ow-stage-sets";

type Shown = { sets: Record<string, PhytoSet>; gatherings: Record<string, Gathering> };
type StageMessage = { kind: "ask" } | ({ kind: "sets" } & Shown);

function shownNow(): Shown {
  const { sets, gatherings } = useLibrary.getState();
  const liveId = useLive.getState().setId;
  const around = liveId ? Object.values(gatherings).filter((g) => g.setIds.includes(liveId)) : [];
  const ids = [...around.flatMap((g) => g.setIds), ...(liveId ? [liveId] : [])];
  const shown: Shown = { sets: {}, gatherings: {} };
  for (const g of around) shown.gatherings[g.id] = g;
  for (const id of ids) if (sets[id]) shown.sets[id] = sets[id];
  return shown;
}

function sameRecords<T>(a: Record<string, T>, b: Record<string, T>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

export function shareStageSets(): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(STAGE_SETS_CHANNEL);
  let last: Shown | null = null;
  const send = (always: boolean) => {
    const shown = shownNow();
    if (
      !always &&
      last &&
      sameRecords(last.sets, shown.sets) &&
      sameRecords(last.gatherings, shown.gatherings)
    ) {
      return;
    }
    last = shown;
    try {
      channel.postMessage({ kind: "sets", ...shown } satisfies StageMessage);
    } catch {}
  };
  channel.onmessage = (e: MessageEvent<StageMessage>) => {
    if (e.data?.kind === "ask") send(true);
  };
  const offLibrary = useLibrary.subscribe((s, prev) => {
    if (s.sets !== prev.sets || s.gatherings !== prev.gatherings) send(false);
  });
  const offLive = useLive.subscribe((s, prev) => {
    if (s.setId !== prev.setId) send(false);
  });
  send(true);
  return () => {
    offLibrary();
    offLive();
    channel.close();
  };
}

export const STAGE_ASK_AGAIN_MS = 2000;
const STAGE_FETCH_AGAIN_MS = 10000;

function liveSlideMissing(): boolean {
  const { setId, slideId } = useLive.getState();
  if (!setId || !slideId) return false;
  return !useLibrary.getState().sets[setId]?.slides.some((s) => s.id === slideId);
}

export function receiveStageSets(onStillMissing: () => void = () => {}): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(STAGE_SETS_CHANNEL);
  const received: Shown = { sets: {}, gatherings: {} };
  const ask = () => {
    try {
      channel.postMessage({ kind: "ask" } satisfies StageMessage);
    } catch {}
  };
  const restore = () => {
    const { sets, gatherings } = useLibrary.getState();
    const lostSets = Object.keys(received.sets).filter((id) => !sets[id]);
    const lostGatherings = Object.keys(received.gatherings).filter((id) => !gatherings[id]);
    if (!lostSets.length && !lostGatherings.length) return;
    useLibrary.setState((s) => ({
      sets: { ...s.sets, ...Object.fromEntries(lostSets.map((id) => [id, received.sets[id]])) },
      gatherings: {
        ...s.gatherings,
        ...Object.fromEntries(lostGatherings.map((id) => [id, received.gatherings[id]])),
      },
    }));
  };
  let askedFor = "";
  const check = () => {
    if (!liveSlideMissing()) {
      askedFor = "";
      return;
    }
    const { setId, slideId } = useLive.getState();
    const key = `${setId}:${slideId}`;
    if (key === askedFor) return;
    askedFor = key;
    ask();
  };
  channel.onmessage = (e: MessageEvent<StageMessage>) => {
    const m = e.data;
    if (m?.kind !== "sets") return;
    Object.assign(received.sets, m.sets);
    Object.assign(received.gatherings, m.gatherings);
    useLibrary.setState((s) => ({
      sets: { ...s.sets, ...m.sets },
      gatherings: { ...s.gatherings, ...m.gatherings },
    }));
  };
  const offLibrary = useLibrary.subscribe((s, prev) => {
    if (s.sets === prev.sets && s.gatherings === prev.gatherings) return;
    restore();
    check();
  });
  const offLive = useLive.subscribe((s, prev) => {
    if (s.setId !== prev.setId || s.slideId !== prev.slideId) check();
  });
  let fetchedAt = 0;
  const again = setInterval(() => {
    if (!liveSlideMissing()) {
      fetchedAt = 0;
      return;
    }
    ask();
    if (Date.now() - fetchedAt < STAGE_FETCH_AGAIN_MS) return;
    fetchedAt = Date.now();
    onStillMissing();
  }, STAGE_ASK_AGAIN_MS);
  ask();
  return () => {
    offLibrary();
    offLive();
    clearInterval(again);
    channel.close();
  };
}
