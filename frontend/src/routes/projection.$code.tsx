import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { DissolveSlide } from "@/components/SlideView";
import { BackgroundOverride } from "@/lib/background-override";
import { APP_NAME } from "@/lib/appConfig";
import { PHONE_UI } from "@/lib/phone-layout";
import type { ViewCodes } from "@/lib/phone-views";
import { ViewMenu } from "@/components/PhoneViews";
import { useGoToView, useHandheld, useViewEntries } from "@/hooks/use-phone-views";
import { visibleVersions } from "@/lib/versions";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { usePreloadImages } from "@/hooks/use-preload-images";
import { PreloadVideos } from "@/components/PreloadVideos";
import { setsAround, setsMedia } from "@/lib/media-preload";
import { ApiError, get } from "@/api/client";
import type { ScreenView } from "@/api/types";
import { listen, readWhileDown, type ChannelAccess } from "@/adapters/live-channel";
import { publicLive, publicLook, publicSets, type PublicLook } from "@/lib/public-view";
import type { LiveState, Set as PhytoSet, Slide } from "@/lib/types";
import { MEDIA_LINK_REFRESH_MS } from "@/lib/media-links";
import { PROJECTION_ENDED } from "@/lib/live-words";

export const Route = createFileRoute("/projection/$code")({
  head: () => ({
    meta: [
      { title: `Projection | ${APP_NAME}` },
      { name: "robots", content: "noindex" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black" },
    ],
  }),
  component: Screen,
});

function Screen() {
  const { code } = Route.useParams();
  if (!PHONE_UI) return <Navigate to="/" replace />;
  return <ScreenView code={code} />;
}

type Phase = "loading" | "live" | "ended";

const MENU_SHOWN_MS = 3000;

function ScreenView({ code }: { code: string }) {
  const [meta, setMeta] = useState<PublicLook | null>(null);
  const [sets, setSets] = useState<Record<string, PhytoSet>>({});
  const [live, setLive] = useState<LiveState | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [codes, setCodes] = useState<ViewCodes | null>(null);
  const seqRef = useRef(-1);

  useEffect(() => {
    let stopped = false;
    let listener: { close(): void } | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let topic = "";
    seqRef.current = -1;
    const down = readWhileDown(() => void load());

    const adoptState = (seq: number, state: Record<string, unknown>) => {
      if (seq < seqRef.current) return;
      seqRef.current = seq;
      setLive(publicLive(state));
    };

    const load = async () => {
      if (retry) clearTimeout(retry);
      retry = null;
      try {
        const view = await get<ScreenView>(`/public/screens/${encodeURIComponent(code)}`, {
          auth: false,
        });
        if (stopped) return;
        setMeta(publicLook(view.set));
        setSets(publicSets(view.set));
        setCodes(view.codes);
        adoptState(view.live.seq, view.live.state as Record<string, unknown>);
        setPhase("live");
        const access = view.channel as unknown as ChannelAccess;
        if (!listener || access.topic !== topic) {
          listener?.close();
          topic = access.topic;
          const mine = listen(
            access,
            {
              onMessage: (m) => {
                if (m.event === "state") {
                  adoptState(
                    Number(m.payload.seq ?? 0),
                    (m.payload.state ?? {}) as Record<string, unknown>,
                  );
                } else if (m.event === "content") {
                  void load();
                } else if (m.event === "ended") {
                  setPhase("ended");
                  setLive(null);
                  setCodes(null);
                  down.stop();
                  listener?.close();
                  listener = null;
                }
              },
              onStatus: (connected) => {
                if (stopped || listener !== mine) return;
                down.connected(connected);
                if (connected) void load();
              },
            },
            { checkIn: true },
          );
          listener = mine;
          down.connected(false);
        }
      } catch (e) {
        if (stopped) return;
        if (e instanceof ApiError && e.status === 404) {
          setPhase("ended");
          setLive(null);
          setCodes(null);
          down.stop();
          listener?.close();
          listener = null;
          return;
        }
        retry = setTimeout(load, 5000);
      }
    };
    void load();
    const onVisible = () => {
      if (!document.hidden && !stopped) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    const relink = setInterval(() => {
      if (!stopped) void load();
    }, MEDIA_LINK_REFRESH_MS);
    return () => {
      stopped = true;
      down.stop();
      clearInterval(relink);
      if (retry) clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      listener?.close();
    };
  }, [code]);

  useWakeLock();
  useEffect(() => {
    const prev = document.body.style.background;
    document.body.style.background = "black";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.background = prev;
    };
  }, []);

  const [upright, setUpright] = useState(false);
  useEffect(() => {
    const on = () => setUpright(window.innerHeight > window.innerWidth);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const handheld = useHandheld();

  const [armed, setArmed] = useState(
    () => typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive === true,
  );
  useEffect(() => {
    if (armed) return;
    const arm = () => setArmed(true);
    window.addEventListener("pointerdown", arm, { once: true });
    window.addEventListener("keydown", arm, { once: true });
    return () => {
      window.removeEventListener("pointerdown", arm);
      window.removeEventListener("keydown", arm);
    };
  }, [armed]);

  const views = useViewEntries("screen", codes, handheld);
  const goTo = useGoToView();
  const [touches, setTouches] = useState(0);
  const [menuShown, setMenuShown] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!touches || menuOpen) return;
    setMenuShown(true);
    const t = setTimeout(() => setMenuShown(false), MENU_SHOWN_MS);
    return () => clearTimeout(t);
  }, [touches, menuOpen]);

  const set = live?.setId ? sets[live.setId] : undefined;
  const rawSlide = set?.slides.find((s) => s.id === live?.slideId) ?? null;
  const lastSlide = useRef<Slide | null>(null);
  if (rawSlide) lastSlide.current = rawSlide;
  const slide = rawSlide ?? (live?.setId && live.slideId ? lastSlide.current : null);
  if (!live?.setId) lastSlide.current = null;
  const template =
    set?.kind === "song"
      ? meta?.songTemplate
      : set?.kind === "scripture" || set?.kind === "message"
        ? meta?.scriptureTemplate
        : set?.template;
  const hideContent = phase !== "live" || !meta || !live || !slide;
  const waiting = phase !== "live" || !live?.setId;
  const needsArm = !armed && !hideContent && slide?.kind === "video";

  const media = useMemo(() => {
    const ids = meta?.setIds ?? [];
    return {
      images: setsMedia(
        ids.map((id) => sets[id]),
        meta?.background,
      ).images,
      videos: setsMedia(
        setsAround(ids, live?.setId ?? null).map((id) => sets[id]),
        meta?.background,
      ).videos,
    };
  }, [meta, sets, live?.setId]);
  usePreloadImages(media.images);

  return (
    <div
      className="fixed inset-0 flex items-center justify-center bg-black"
      onPointerDown={() => setTouches((n) => n + 1)}
    >
      {hideContent || !meta || !live ? (
        <div className="h-full w-full bg-black" />
      ) : (
        <BackgroundOverride.Provider value={meta.background}>
          <DissolveSlide
            slide={slide}
            versions={visibleVersions(set ?? null)}
            variant="stage"
            durationMs={meta.fadeMs}
            template={template}
            videoCmd={live.videoCmd}
            refreshKey={live.refresh}
            playbackEnabled={armed}
            className="h-full w-full"
          />
        </BackgroundOverride.Provider>
      )}
      <PreloadVideos urls={media.videos} />
      <div
        className="pointer-events-none absolute inset-0 bg-black"
        style={{
          opacity: live?.blackout ? 1 : 0,
          transition:
            (live?.blackoutFadeMs ?? 0) > 0
              ? `opacity ${live?.blackoutFadeMs}ms ease-in-out`
              : undefined,
        }}
      />
      {needsArm && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/70 text-white">
          <span className="rounded-full border border-white/40 bg-black px-6 py-3 text-lg font-medium">
            Tap to enable video playback
          </span>
        </div>
      )}
      {waiting && phase === "live" && handheld && upright && (
        <p className="mono pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-[10px] uppercase tracking-wider text-white/40">
          Turn this phone sideways
        </p>
      )}
      {waiting && phase !== "loading" && (
        <p className="mono pointer-events-none absolute inset-x-0 bottom-[max(2rem,env(safe-area-inset-bottom))] text-center text-[10px] uppercase tracking-wider text-white/40">
          {phase === "live" ? (
            <>
              Waiting for the operator
              <LoadingDots />
            </>
          ) : (
            PROJECTION_ENDED
          )}
        </p>
      )}

      {(menuShown || menuOpen) && views.length > 0 && (
        <div className="absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.75rem,env(safe-area-inset-top))] z-20 duration-150 animate-in fade-in-0">
          <ViewMenu entries={views} onPick={goTo} dark onOpenChange={setMenuOpen} />
        </div>
      )}
    </div>
  );
}

function LoadingDots() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((v) => (v + 1) % 4), 400);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      {[1, 2, 3].map((i) => (
        <span key={i} className={n >= i ? "opacity-100" : "opacity-0"}>
          .
        </span>
      ))}
    </>
  );
}
