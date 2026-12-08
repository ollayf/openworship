import { useEffect, useMemo, useState } from "react";
import { LOOKUP_DELAY_MS, lookupsNotInCatalogue, shouldLookUp } from "@/lib/song-lookup";
import { preloadSongs, searchSongs, type SongResult } from "@/lib/songs";
import { useLibrary } from "@/lib/store";

export function useSongLookup(query: string, enabled = true) {
  const [found, setFound] = useState<{ query: string; results: SongResult[] }>({
    query: "",
    results: [],
  });
  const [busy, setBusy] = useState(false);
  const sets = useLibrary((s) => s.sets);
  const q = query.trim();
  const active = enabled && shouldLookUp(q);

  useEffect(() => {
    if (enabled) preloadSongs();
  }, [enabled]);

  useEffect(() => {
    if (!active) {
      setBusy(false);
      return;
    }
    let live = true;
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const { local, online } = await searchSongs(q);
        if (!live) return;
        setFound({ query: q, results: local });
        const all = await online;
        if (live) setFound({ query: q, results: all });
      } catch {
        if (live) setFound({ query: q, results: [] });
      } finally {
        if (live) setBusy(false);
      }
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, active]);

  const results = useMemo(
    () =>
      active && found.query === q
        ? lookupsNotInCatalogue(
            found.results,
            Object.values(sets ?? {}).map((d) => d.name),
          )
        : [],
    [active, found, q, sets],
  );
  return { results, busy: active && busy };
}
