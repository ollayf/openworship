import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { DissolveSlide } from "@/components/SlideView";
import { BackgroundOverride } from "@/lib/background-override";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { APP_NAME } from "@/lib/appConfig";
import { PHONE_UI } from "@/lib/phone-layout";
import { isHandheld, screenDevice, type ScreenDevice } from "@/lib/screen-device";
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

function ScreenView({ code }: { code: string }) {
  const [meta, setMeta] = useState<PublicLook | null>(null);
  const [sets, setSets] = useState<Record<string, PhytoSet>>({});
  const [live, setLive] = useState<LiveState | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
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

  const [device, setDevice] = useState<ScreenDevice>("computer");
  const [upright, setUpright] = useState(false);
  useEffect(() => {
    setDevice(screenDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0));
    const on = () => setUpright(window.innerHeight > window.innerWidth);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const handheld = isHandheld(device);
  const [standalone, setStandalone] = useState(false);
  useEffect(() => {
    setStandalone(
      (navigator as Navigator & { standalone?: boolean }).standalone === true ||
        window.matchMedia("(display-mode: standalone)").matches,
    );
  }, []);

  const [popup, setPopup] = useState<"intro" | "steps" | null>("intro");
  const [armed, setArmed] = useState(false);
  const close = () => {
    setPopup(null);
    setArmed(true);
    if (!handheld) document.documentElement.requestFullscreen?.().catch(() => {});
  };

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
    <div className="fixed inset-0 flex items-center justify-center bg-black">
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
      {waiting && popup === null && handheld && upright && (
        <p className="mono pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-[10px] uppercase tracking-wider text-white/40">
          Turn this phone sideways
        </p>
      )}
      {waiting && (popup === null || phase === "ended") && phase !== "loading" && (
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

      <AlertDialog open={popup !== null && phase === "live"}>
        <AlertDialogContent className="gap-0 rounded-3xl p-8">
          {popup === "steps" ? (
            <>
              <AlertDialogTitle className="text-2xl font-normal leading-tight">
                Add to Home Screen
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <ol className="mt-4 list-decimal space-y-2 pl-5 text-base text-foreground">
                  <li>Tap the Share icon in Safari&apos;s toolbar.</li>
                  <li>Scroll down and tap Add to Home Screen.</li>
                  <li>
                    Open {APP_NAME} from your home screen. It opens without Safari&apos;s bars, so
                    only the slides show on your TV.
                  </li>
                </ol>
              </AlertDialogDescription>
              <div className="mt-8 flex gap-3">
                <button
                  type="button"
                  onClick={() => setPopup("intro")}
                  className="mono uppercase flex-1 rounded-full border border-foreground py-2 text-sm"
                >
                  Back
                </button>
              </div>
            </>
          ) : (
            <>
              <AlertDialogTitle className="text-2xl font-normal leading-tight">
                Connect a screen
              </AlertDialogTitle>
              <AlertDialogDescription className="mt-4 text-pretty text-base text-foreground">
                This screen shows the slides of a live session. They are controlled from {APP_NAME},
                on a computer or a phone. Once you&apos;re ready, connect this device to your TV or
                projector.
              </AlertDialogDescription>
              <div className="mt-8 flex gap-3">
                <button
                  type="button"
                  onClick={close}
                  className="mono uppercase flex-1 rounded-full bg-foreground py-2 text-sm text-background"
                >
                  Close
                </button>
                {device === "ios" && !standalone && (
                  <button
                    type="button"
                    onClick={() => setPopup("steps")}
                    className="mono uppercase flex-1 rounded-full border border-foreground py-2 text-sm"
                  >
                    Add to Home Screen
                  </button>
                )}
              </div>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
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
