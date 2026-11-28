import { useEffect, useState } from "react";
import { useSyncStatusStore, type PullProgress, type SyncState } from "@/lib/sync-status";

export { useSyncStatusStore } from "@/lib/sync-status";
export type { PullProgress, SyncState } from "@/lib/sync-status";

/** The in-flight account pull, or null when none is running. */
export function useAccountPull(): PullProgress | null {
  return useSyncStatusStore((s) => s.pull);
}

export function useSyncStatus(): SyncState {
  const storeStatus = useSyncStatusStore((s) => s.status);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  if (!isOnline) return "offline";
  return storeStatus;
}
