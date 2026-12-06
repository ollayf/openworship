import { DEFAULT_BACKGROUND, parseBackground } from "./background";
import {
  DEFAULT_FADE_MS,
  DEFAULT_SCRIPTURE_TEMPLATE,
  DEFAULT_SONG_TEMPLATE,
  parseFadeMs,
  parseTemplate,
} from "./slide-settings";
import type { Background, SetTemplate } from "./types";

export type WorkspaceLook = {
  background: Background;
  songTemplate: SetTemplate;
  scriptureTemplate: SetTemplate;
  fadeMs: number;
};

const DEVICE_KEY = "workspace-look-v1:";

function parseLook(value: unknown): Partial<WorkspaceLook> {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const out: Partial<WorkspaceLook> = {};
  const background = parseBackground(v.background);
  if (background) out.background = background;
  const songTemplate = parseTemplate(v.songTemplate);
  if (songTemplate) out.songTemplate = songTemplate;
  const scriptureTemplate = parseTemplate(v.scriptureTemplate);
  if (scriptureTemplate) out.scriptureTemplate = scriptureTemplate;
  const fadeMs = parseFadeMs(v.fadeMs);
  if (fadeMs !== null) out.fadeMs = fadeMs;
  return out;
}

export function readDeviceLook(workspace: string): Partial<WorkspaceLook> {
  try {
    const raw = localStorage.getItem(DEVICE_KEY + workspace);
    return raw ? parseLook(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function writeDeviceLook(workspace: string, patch: Partial<WorkspaceLook>): void {
  try {
    const next = { ...readDeviceLook(workspace), ...patch };
    localStorage.setItem(DEVICE_KEY + workspace, JSON.stringify(next));
  } catch {}
}

export function lookOf(saved: unknown, ...fallbacks: Partial<WorkspaceLook>[]): WorkspaceLook {
  const layers = [parseLook(saved), ...fallbacks];
  const pick = <K extends keyof WorkspaceLook>(k: K) => layers.find((l) => l[k] !== undefined)?.[k];
  return {
    background: pick("background") ?? { ...DEFAULT_BACKGROUND },
    songTemplate: pick("songTemplate") ?? { ...DEFAULT_SONG_TEMPLATE },
    scriptureTemplate: pick("scriptureTemplate") ?? { ...DEFAULT_SCRIPTURE_TEMPLATE },
    fadeMs: pick("fadeMs") ?? DEFAULT_FADE_MS,
  };
}
