import type { Slot } from "./device";

export const OFFLINE_COMPUTER = "Offline: phones and Screens aren't updating";
export const OUTPUT_OFFLINE =
  "Output can't open while offline. An Output window that is already open keeps working.";
export const END_OFFLINE =
  "The session can't end while offline. End it once the connection is back.";
export const OFFLINE_SHORT = "Offline";
export const QR_OFFLINE = "Phones can't join until the connection is back";
export const OFFLINE_PHONE = "Not connected: your taps won't reach the screen";
export const VISITOR_LINE = "Sign in to show this on other screens or control it from your phone.";
export const END_QUESTION = "End the session?";
export const END_BODY =
  "Screens go dark, phones stop controlling, and the Sheet link and the Projection link stop working.";

const kindWord = (slot: Slot) => (slot === "phone" ? "phone" : "computer");

export function askText(slot: Slot) {
  return `This Set is being presented from another ${kindWord(slot)}.`;
}

export function lostText(slot: Slot) {
  return `Another ${kindWord(slot)} took control`;
}

export const SESSION_ENDED = "This session has ended.";
export const LINK_ENDED = "This link has ended.";
export const EMPTY_SET = "Nothing is in this set yet.";
export const PROJECTION_ENDED = "This Projection link has ended";
