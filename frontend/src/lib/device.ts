import { isTablet } from "./native-app";

const DEVICE_KEY = "ow-device-v1";
let memory: string | null = null;

function fresh(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function deviceId(): string {
  if (memory) return memory;
  try {
    const kept = localStorage.getItem(DEVICE_KEY);
    if (kept && kept.length >= 8) return (memory = kept);
    const made = fresh();
    localStorage.setItem(DEVICE_KEY, made);
    return (memory = made);
  } catch {
    return (memory = fresh());
  }
}

export type Slot = "computer" | "phone";

export function slotFor(phoneLayout: boolean, tablet: boolean = isTablet()): Slot {
  return phoneLayout || tablet ? "phone" : "computer";
}
