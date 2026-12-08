import { applyDividers } from "./apply-dividers";
import { guessKey, hasChords, normaliseKeyTag } from "./chords";
import { plainSongSlides } from "./song-roles";
import type { SongResult } from "./songs";
import { useLibrary } from "./store";
import type { Set as PhytoSet } from "./types";

export const LOOKUP_MIN_LETTERS = 3;
export const LOOKUP_DELAY_MS = 300;

export function shouldLookUp(query: string): boolean {
  return query.trim().length >= LOOKUP_MIN_LETTERS;
}

function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function lookupsNotInCatalogue(
  results: SongResult[],
  itemNames: Iterable<string>,
): SongResult[] {
  const taken = new Set(Array.from(itemNames, nameKey));
  return results.filter((r) => !taken.has(nameKey(r.title)));
}

export function linesPerSlide(): number {
  try {
    const stored = localStorage.getItem("phyto_lines_per_slide");
    return stored ? Math.max(1, Number(stored) || 2) : 2;
  } catch {
    return 2;
  }
}

export function songFromLookup(
  result: SongResult,
  linesPer: number,
): Omit<PhytoSet, "id" | "createdAt" | "updatedAt"> {
  const lyrics = applyDividers(result.lyrics, linesPer);
  const key = (result.key ? normaliseKeyTag(result.key) : null) ?? guessKey(lyrics);
  return {
    name: result.title,
    kind: "song",
    slides: plainSongSlides(lyrics, [], false),
    ...(hasChords(lyrics) && key
      ? { chords: { key, display: "letters" as const, hidden: true } }
      : {}),
  };
}

export function addSongToSet(gatheringId: string, song: SongResult | string): string {
  const { createSet, addSetToGathering } = useLibrary.getState();
  const id = createSet(
    typeof song === "string"
      ? { name: song, kind: "song", slides: [] }
      : songFromLookup(song, linesPerSlide()),
  );
  addSetToGathering(gatheringId, id);
  return id;
}
