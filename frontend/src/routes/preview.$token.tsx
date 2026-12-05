import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { SlideView } from "@/components/SlideView";
import { BackgroundOverride } from "@/lib/background-override";
import { APP_NAME } from "@/lib/appConfig";
import { ApiError, get } from "@/api/client";
import type { PreviewView } from "@/api/types";
import { publicItemToSet, publicLook, publicSections } from "@/lib/public-view";
import { visibleVersions } from "@/lib/versions";
import { sectionLabels } from "@/lib/arrangements";
import type { Set as PhytoSet } from "@/lib/types";

export const Route = createFileRoute("/preview/$token")({
  head: () => ({
    meta: [{ title: `Preview | ${APP_NAME}` }, { name: "robots", content: "noindex" }],
  }),
  component: Preview,
});

const KIND: Record<string, string> = {
  song: "Song",
  scripture: "Scripture",
  media: "Media",
  message: "Message",
};

function Preview() {
  const { token } = Route.useParams();
  const [view, setView] = useState<PreviewView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    setView(null);
    setProblem(null);
    get<PreviewView>(`/public/preview/${encodeURIComponent(token)}`, { auth: false })
      .then((v) => {
        if (!stopped) setView(v);
      })
      .catch((e) => {
        if (stopped) return;
        setProblem(
          e instanceof ApiError && e.status === 404
            ? e.message
            : "Couldn't load this preview. Try again.",
        );
      });
    return () => {
      stopped = true;
    };
  }, [token]);

  useEffect(() => {
    document.title = view?.set.title ? `${view.set.title} | Preview` : "Preview";
  }, [view]);

  const look = useMemo(() => (view ? publicLook(view.set) : null), [view]);
  const ordered = useMemo(() => {
    if (!view) return [];
    const byId = new Map(view.set.items.map((i) => [i.id, publicItemToSet(i)]));
    return view.set.entries.map((e) => byId.get(e.item_id)).filter((s): s is PhytoSet => !!s);
  }, [view]);
  const sections = useMemo(() => (view ? publicSections(view.set) : null), [view]);

  if (problem) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black px-6 text-center text-white">
        <p data-testid="preview-problem">{problem}</p>
      </div>
    );
  }
  if (!view || !look) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-white">
        <p className="text-sm opacity-50">Loading…</p>
      </div>
    );
  }

  const expires = new Date(view.expires_at * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <BackgroundOverride.Provider value={look.background}>
      <div className="min-h-screen bg-background text-foreground">
        <main className="mx-auto w-full max-w-6xl px-6 py-10">
          <div className="mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Preview · read-only · until {expires}
          </div>
          <h1 className="mt-2 text-3xl" data-testid="preview-title">
            {view.set.title || "Untitled"}
          </h1>
          {ordered.map((item, n) => {
            const template =
              item.kind === "song"
                ? look.songTemplate
                : item.kind === "scripture" || item.kind === "message"
                  ? look.scriptureTemplate
                  : item.template;
            const arrangement = sectionLabels(item.slides, sections?.arranged[item.id] ?? []);
            const hidden = sectionLabels(item.slides, sections?.hidden[item.id] ?? []);
            return (
              <section key={`${item.id}-${n}`} className="mt-10" data-testid="preview-item">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <h2 className="text-xl">{item.name || "Untitled"}</h2>
                  <span className="mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {KIND[item.kind] ?? item.kind} · {item.slides.length} slides
                  </span>
                </div>
                {view.kind === "set" && (arrangement.length || hidden.length) ? (
                  <p className="mono mt-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                    {arrangement.length ? `Arrangement: ${arrangement.join(", ")}` : ""}
                    {hidden.length ? ` Hidden: ${hidden.join(", ")}` : ""}
                  </p>
                ) : null}
                <ol className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {item.slides.map((slide, i) => (
                    <li key={slide.id || i} data-testid="preview-slide">
                      <div className="overflow-hidden rounded-xl border border-foreground/20">
                        <SlideView
                          slide={slide}
                          versions={visibleVersions(item)}
                          variant="preview"
                          template={template}
                          imageFit={slide.imageFit}
                        />
                      </div>
                      <div className="mono mt-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                        {i + 1}
                        {slide.section ? ` · ${slide.section}` : ""}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
        </main>
      </div>
    </BackgroundOverride.Provider>
  );
}
