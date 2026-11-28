import { create } from "zustand";

export type SyncState = "synced" | "syncing" | "offline";

/** Progress of an account pull (the post-login diff + merge pass).
 *  `total` is 0 until the fetch knows how many sets need downloading.
 *  `fresh`: the device had no sets or gatherings when it started, so the
 *  account is arriving piece by piece and the home waits for all of it. */
export type PullProgress = { done: number; total: number; fresh?: boolean };

interface SyncStatusStore {
  status: SyncState;
  setStatus: (status: SyncState) => void;
  /** Non-null while the signed-in account pull is running. Lifecycle is owned
   *  by runDiff in __root.tsx (set on entry, cleared in finally); fetchRemote
   *  only reports numbers INTO an already-active pull, so other fetch callers
   *  can never strand a non-null pull that nobody clears. */
  pull: PullProgress | null;
  setPull: (pull: PullProgress | null) => void;
}

export const useSyncStatusStore = create<SyncStatusStore>((set) => ({
  status: "synced",
  setStatus: (status) => set({ status }),
  pull: null,
  setPull: (pull) => set({ pull }),
}));
