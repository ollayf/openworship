export const MAX_PINS = 2;
const STORE = "ow-sheet-pins";

export function togglePin(pins: string[], key: string): string[] {
  if (pins.includes(key)) return pins.filter((k) => k !== key);
  return [...pins, key].slice(-MAX_PINS);
}

export function pinsIn(pins: string[], keys: string[]): string[] {
  return pins.filter((k) => keys.includes(k)).slice(-MAX_PINS);
}

function readAll(): Record<string, string[]> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (e): e is [string, string[]] =>
          Array.isArray(e[1]) && e[1].every((k) => typeof k === "string"),
      ),
    );
  } catch {
    return {};
  }
}

export function loadPins(itemId: string): string[] {
  return (readAll()[itemId] ?? []).slice(-MAX_PINS);
}

export function savePins(itemId: string, pins: string[]) {
  try {
    const all = readAll();
    if (pins.length) all[itemId] = pins.slice(-MAX_PINS);
    else delete all[itemId];
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch {}
}
