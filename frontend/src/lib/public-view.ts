import type { PublicItem, PublicSet } from "@/api/types";
import { parseBackground } from "./background";
import { parseFadeMs, parseTemplate } from "./slide-settings";
import type { Background, LiveState, Set as PhytoSet, SetTemplate } from "./types";

export type PublicLook = {
  setIds: string[];
  songTemplate?: SetTemplate;
  scriptureTemplate?: SetTemplate;
  background: Background;
  fadeMs: number;
};

export function publicItemToSet(i: PublicItem): PhytoSet {
  const { format: _format, ...content } = i.content as Record<string, unknown>;
  return {
    ...(content as Partial<PhytoSet>),
    slides: (content.slides as PhytoSet["slides"]) ?? [],
    id: i.id,
    name: i.title,
    kind: i.kind,
    createdAt: 0,
    updatedAt: 0,
  };
}

export function publicSets(set: PublicSet): Record<string, PhytoSet> {
  return Object.fromEntries(set.items.map((i) => [i.id, publicItemToSet(i)]));
}

export function publicLook(set: PublicSet): PublicLook {
  const s = (set.settings ?? {}) as Record<string, unknown>;
  return {
    setIds: set.entries.map((e) => e.item_id),
    songTemplate: parseTemplate(s.songTemplate) ?? undefined,
    scriptureTemplate: parseTemplate(s.scriptureTemplate) ?? undefined,
    background: parseBackground(s.background) ?? { bg: "black", bgDim: 40 },
    fadeMs: parseFadeMs(s.fadeMs) ?? 0,
  };
}

export function publicSections(set: PublicSet) {
  const hidden: Record<string, string[]> = {};
  const arranged: Record<string, string[]> = {};
  for (const e of set.entries) {
    if (e.hidden_sections?.length) hidden[e.item_id] = e.hidden_sections;
    if (e.arrangement?.length) arranged[e.item_id] = e.arrangement;
  }
  return { hidden, arranged };
}

export function publicLive(state: Record<string, unknown> | null | undefined): LiveState {
  const s = (state ?? {}) as Partial<LiveState>;
  return {
    setId: s.setId ?? null,
    slideId: s.slideId ?? null,
    slideOcc: s.slideOcc ?? 0,
    blackout: !!s.blackout,
    clear: !!s.clear,
    blackoutFadeMs: s.blackoutFadeMs ?? 0,
    videoCmd: s.videoCmd,
    videoEnded: s.videoEnded,
    refresh: s.refresh,
  };
}
