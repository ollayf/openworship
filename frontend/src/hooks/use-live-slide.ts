import { useMemo, useRef } from "react";
import { useLibrary, useLive, useScriptureTemplateDraft, useSongTemplateDraft } from "@/lib/store";
import type { Slide } from "@/lib/types";

export function useLiveSlide() {
  const live = useLive();
  const liveSet = useLibrary((s) => (live.setId ? s.sets[live.setId] : null));
  const songTemplate = useLibrary((s) => s.songTemplate);
  const songDraft = useSongTemplateDraft((s) => s.draft);
  const scriptureTemplate = useLibrary((s) => s.scriptureTemplate);
  const scriptureDraft = useScriptureTemplateDraft((s) => s.draft);
  const raw = useMemo(
    () => liveSet?.slides.find((s) => s.id === live.slideId) ?? null,
    [liveSet, live.slideId],
  );
  const last = useRef<Slide | null>(null);
  if (raw) last.current = raw;
  const slide = raw ?? (live.setId && live.slideId ? last.current : null);
  const template =
    liveSet?.kind === "song"
      ? (songDraft ?? songTemplate)
      : liveSet?.kind === "scripture" || liveSet?.kind === "message"
        ? (scriptureDraft ?? scriptureTemplate)
        : liveSet?.template;
  return { live, liveSet, slide, template };
}
