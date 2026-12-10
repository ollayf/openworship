import { useSyncExternalStore } from "react";

export const NO_CHORDS_NOTICE_KEY = "no-chords-notice-v1";

const listeners = new Set<() => void>();
let dismissedHere = false;

export function noChordsNoticeDismissed(): boolean {
  if (dismissedHere) return true;
  try {
    return localStorage.getItem(NO_CHORDS_NOTICE_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissNoChordsNotice() {
  dismissedHere = true;
  try {
    localStorage.setItem(NO_CHORDS_NOTICE_KEY, "1");
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNoChordsNoticeDismissed(): boolean {
  return useSyncExternalStore(subscribe, noChordsNoticeDismissed, () => false);
}
