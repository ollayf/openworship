import type { SetTemplate } from "./types";

const SLIDE_FONT_STACK = "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";

// Spread these (`{ ...DEFAULT_* }`) so each caller gets a fresh object.
export const DEFAULT_SONG_TEMPLATE: SetTemplate = {
  fontScale: 1,
  fontFamily: SLIDE_FONT_STACK,
  bg: "black",
  position: "centre",
  textCase: "mixed",
};
export const DEFAULT_SCRIPTURE_TEMPLATE: SetTemplate = {
  fontScale: 1,
  fontFamily: SLIDE_FONT_STACK,
  bg: "black",
  align: "left",
  referencePosition: "below",
};
export const DEFAULT_FADE_MS = 0;

export type SlideSettings = {
  songTemplate: SetTemplate;
  scriptureTemplate: SetTemplate;
  fadeMs: number;
};

/** The account's copy; a field is null when the account has never saved it. */
export type FetchedSlideSettings = {
  songTemplate: SetTemplate | null;
  scriptureTemplate: SetTemplate | null;
  fadeMs: number | null;
};

const TEMPLATE_KEYS = [
  "fontScale",
  "fontFamily",
  "bg",
  "align",
  "referencePosition",
  "position",
  "textCase",
] as const;

/** A stored value as a SetTemplate, anything unknown dropped. Null when it
 *  isn't an object at all (nothing stored yet). */
export function parseTemplate(value: unknown): SetTemplate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const out: SetTemplate = {};
  if (typeof v.fontScale === "number" && Number.isFinite(v.fontScale) && v.fontScale > 0) {
    out.fontScale = v.fontScale;
  }
  if (typeof v.fontFamily === "string" && v.fontFamily) out.fontFamily = v.fontFamily;
  if (v.bg === "black" || v.bg === "white") out.bg = v.bg;
  if (v.align === "center" || v.align === "left") out.align = v.align;
  if (v.referencePosition === "above" || v.referencePosition === "below") {
    out.referencePosition = v.referencePosition;
  }
  if (v.position === "top" || v.position === "centre") out.position = v.position;
  if (v.textCase === "upper" || v.textCase === "mixed") out.textCase = v.textCase;
  return out;
}

/** A stored fade time in ms, or null when nothing usable is stored. */
export function parseFadeMs(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.round(value));
}

export function sameTemplate(a: SetTemplate, b: SetTemplate): boolean {
  return TEMPLATE_KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null));
}
