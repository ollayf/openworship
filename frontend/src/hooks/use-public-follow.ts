import { useEffect, useRef, useState } from "react";
import { ApiError, get } from "@/api/client";
import type { PublicSet } from "@/api/types";
import { listen, readWhileDown, type ChannelAccess } from "@/adapters/live-channel";
import { MEDIA_LINK_REFRESH_MS } from "@/lib/media-links";
import type { ViewCodes } from "@/lib/phone-views";

export type FollowStatus = "loading" | "not-found" | "ready";

export type PublicFollowView = {
  set: PublicSet;
  live?: { seq: number; state: Record<string, unknown> | object } | null;
  channel: Record<string, unknown>;
  codes?: ViewCodes | null;
};

export function usePublicFollow(path: string) {
  const [status, setStatus] = useState<FollowStatus>("loading");
  const [view, setView] = useState<PublicFollowView | null>(null);
  const [liveSetId, setLiveSetId] = useState<string | null>(null);
  const [liveSlide, setLiveSlide] = useState<{ id: string | null; occ: number }>({
    id: null,
    occ: 0,
  });
  const [isLive, setIsLive] = useState(false);
  const seqRef = useRef(-1);

  useEffect(() => {
    let stopped = false;
    let listener: { close(): void } | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let topic = "";
    seqRef.current = -1;
    const down = readWhileDown(() => void load());

    const adopt = (seq: number, state: Record<string, unknown> | null) => {
      if (seq < seqRef.current) return;
      seqRef.current = seq;
      setLiveSetId(typeof state?.setId === "string" ? state.setId : null);
      setLiveSlide({
        id: typeof state?.slideId === "string" ? state.slideId : null,
        occ: typeof state?.slideOcc === "number" ? state.slideOcc : 0,
      });
    };

    const load = async () => {
      if (retry) clearTimeout(retry);
      retry = null;
      try {
        const v = await get<PublicFollowView>(path, { auth: false });
        if (stopped) return;
        setView(v);
        setStatus("ready");
        setIsLive(!!v.live);
        if (v.live) adopt(v.live.seq, v.live.state as Record<string, unknown>);
        else {
          seqRef.current = -1;
          setLiveSetId(null);
          setLiveSlide({ id: null, occ: 0 });
        }
        const access = v.channel as unknown as ChannelAccess;
        if (!listener || access.topic !== topic) {
          listener?.close();
          topic = access.topic;
          const mine = listen(access, {
            onMessage: (m) => {
              if (m.event === "state") {
                setIsLive(true);
                adopt(
                  Number(m.payload.seq ?? 0),
                  (m.payload.state ?? {}) as Record<string, unknown>,
                );
              } else {
                void load();
              }
            },
            onStatus: (connected) => {
              if (stopped || listener !== mine) return;
              down.connected(connected);
              if (connected) void load();
            },
          });
          listener = mine;
          down.connected(false);
        }
      } catch (e) {
        if (stopped) return;
        if (e instanceof ApiError && e.status === 404) {
          setStatus("not-found");
          setView(null);
          down.stop();
          listener?.close();
          listener = null;
          return;
        }
        retry = setTimeout(load, 8000);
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
  }, [path]);

  return { status, view, liveSetId, liveSlide, isLive };
}
