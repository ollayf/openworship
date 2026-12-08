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

export function receiveStageSets(): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(STAGE_SETS_CHANNEL);
  channel.onmessage = (e: MessageEvent<StageMessage>) => {
    const m = e.data;
    if (m?.kind !== "sets") return;
    useLibrary.setState((s) => ({
      sets: { ...s.sets, ...m.sets },
      gatherings: { ...s.gatherings, ...m.gatherings },
    }));
  };
  channel.postMessage({ kind: "ask" } satisfies StageMessage);
  return () => channel.close();
}
