import { useMemo } from "react";
import type { PublicSet } from "@/api/types";
import type { PhoneSet } from "@/lib/phone-viewer";
import { publicItemToSet, publicSections } from "@/lib/public-view";
import type { Set as PhytoSet } from "@/lib/types";
import { visibleVersions } from "@/lib/versions";

function toPhoneSet(set: PhytoSet): PhoneSet {
  return {
    id: set.id,
    title: set.name,
    type: set.kind,
    slides: set.slides,
    chords: set.chords,
    ...(set.songLayout === "multilang" && set.langs?.length
      ? { langs: set.langs, langsShown: set.langsShown }
      : {}),
    versions: visibleVersions({ versions: set.versions, slides: set.slides }),
  };
}

export function useFollowerSets(set: PublicSet | null | undefined) {
  return useMemo(() => {
    if (!set) return { sets: [], hiddenBySet: {}, arrangementsBySet: {}, itemIds: [] };
    const byId = new Map(set.items.map((i) => [i.id, publicItemToSet(i)]));
    const ordered = set.entries.map((e) => byId.get(e.item_id)).filter((s): s is PhytoSet => !!s);
    const unique = [...new Map(ordered.map((s) => [s.id, s])).values()];
    const { hidden, arranged } = publicSections(set);
    return {
      sets: unique.map(toPhoneSet),
      hiddenBySet: hidden as Record<string, string[]>,
      arrangementsBySet: arranged as Record<string, string[]>,
      itemIds: unique.map((s) => s.id),
    };
  }, [set]);
}
