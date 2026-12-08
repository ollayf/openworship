import { create } from "zustand";
import { hapticRhythm } from "./haptics";
import { leave, present, useControl, type ControlState } from "./live-control";

export type RemoteStatus = "idle" | "connecting" | "waiting" | "connected" | "denied";

interface RemoteStore {
  status: RemoteStatus;
  screens: number;
  screensKnown: boolean;
  reconnecting: boolean;
  slug: string | null;
  screenUrl: string | null;
  gatheringId: string | null;
  target: string | null;
  proceeded: boolean;
  choose: (gatheringId: string | null) => void;
  start: (gatheringId: string, slug?: string | null) => void;
  proceed: () => void;
  stop: () => void;
}

export function remoteStatus(
  c: Pick<ControlState, "role" | "held" | "screens">,
  was: RemoteStatus,
  proceeded: boolean,
): RemoteStatus {
  if (c.role === "off")
    return was === "connecting" ? "denied" : was === "denied" ? "denied" : "idle";
  if (c.role === "ended") return "idle";
  if (c.role === "starting") return "connecting";
  if (c.role !== "control") return "connected";
  const screenOrComputer = c.held.includes("computer") || (c.screens ?? 0) > 0;
  return screenOrComputer || proceeded || c.screens === null ? "connected" : "waiting";
}

export const useRemote = create<RemoteStore>((set, get) => ({
  status: "idle",
  screens: 0,
  screensKnown: true,
  reconnecting: false,
  slug: null,
  screenUrl: null,
  gatheringId: null,
  target: null,
  proceeded: false,
  choose: (gatheringId) => set({ target: gatheringId }),
  start: (gatheringId) => {
    const cur = get();
    if (cur.status !== "idle" && cur.status !== "denied" && cur.gatheringId === gatheringId) return;
    set({ gatheringId, target: gatheringId, proceeded: false, status: "connecting" });
    present(gatheringId, "phone");
    follow();
  },
  proceed: () => {
    set({ proceeded: true });
    follow();
  },
  stop: () => {
    const wasConnected = get().status === "connected";
    leave();
    set({ status: "idle", gatheringId: null, proceeded: false, screens: 0, reconnecting: false });
    if (wasConnected) hapticRhythm("disconnect");
  },
}));

function follow() {
  const c = useControl.getState();
  const r = useRemote.getState();
  if (!r.gatheringId) return;
  if (c.gatheringId !== r.gatheringId && c.role !== "off") return;
  const status = remoteStatus(c, r.status, r.proceeded);
  if (status === "connected" && r.status !== "connected") hapticRhythm("connect");
  if (status === "idle" && r.status === "connected") hapticRhythm("disconnect");
  useRemote.setState({
    status,
    screens: c.screens ?? 0,
    screensKnown: c.screens !== null,
    reconnecting: !c.online,
    slug: c.screenUrl ? (c.screenUrl.split("/screen/")[1] ?? null) : null,
    screenUrl: c.screenUrl,
    ...(status === "idle" ? { gatheringId: null, proceeded: false } : {}),
  });
}

useControl.subscribe(() => follow());
