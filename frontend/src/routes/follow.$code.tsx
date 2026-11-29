import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { signOut } from "@/lib/auth";
import { signOutAndClearDevice } from "@/lib/account";
import { usePhoneLayout } from "@/hooks/use-phone-layout";
import { isLiveNow } from "@/lib/live-session";
import { PhoneViewer } from "@/components/PhoneViewer";
import type { PhoneSet } from "@/lib/phone-viewer";
import { visibleVersions } from "@/lib/versions";
import { useLibrary } from "@/lib/store";
import { useIsSignedIn, useUserEmail } from "@/lib/authStore";
import { NO_GATHERINGS, ownLiveGathering, PHONE_UI } from "@/lib/phone-layout";
import { ApiError, get } from "@/api/client";
import type { FollowView } from "@/api/types";
import { listen, type ChannelAccess } from "@/adapters/live-channel";
import { publicItemToSet, publicSections } from "@/lib/public-view";
import type { Set as PhytoSet } from "@/lib/types";
import { MEDIA_LINK_REFRESH_MS } from "@/lib/media-links";

type Status = "loading" | "not-found" | "ready";

export const Route = createFileRoute("/follow/$code")({
  head: () => ({
    meta: [{ name: "robots", content: "noindex" }],
  }),
  component: Follower,
});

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

function Follower() {
  const { code } = Route.useParams();
  const [status, setStatus] = useState<Status>("loading");
  const [view, setView] = useState<FollowView | null>(null);
  const [liveSetId, setLiveSetId] = useState<string | null>(null);
  const [isLive, setIsLive] = useState(false);
  const seqRef = useRef(-1);

  useEffect(() => {
    let stopped = false;
    let listener: { close(): void } | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let topic = "";
    seqRef.current = -1;

    const adopt = (seq: number, state: Record<string, unknown> | null) => {
      if (seq < seqRef.current) return;
      seqRef.current = seq;
      setLiveSetId(typeof state?.setId === "string" ? state.setId : null);
    };

    const load = async () => {
      if (retry) clearTimeout(retry);
      retry = null;
      try {
        const v = await get<FollowView>(`/public/follow/${encodeURIComponent(code)}`, {
          auth: false,
        });
        if (stopped) return;
        setView(v);
        setStatus("ready");
        setIsLive(!!v.live);
        if (v.live) adopt(v.live.seq, v.live.state as Record<string, unknown>);
        else {
          seqRef.current = -1;
          setLiveSetId(null);
        }
        const access = v.channel as unknown as ChannelAccess;
        if (!listener || access.topic !== topic) {
          listener?.close();
          topic = access.topic;
          listener = listen(access, {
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
              if (connected && !stopped) void load();
            },
          });
        }
      } catch (e) {
        if (stopped) return;
        if (e instanceof ApiError && e.status === 404) {
          setStatus("not-found");
          setView(null);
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
      clearInterval(relink);
      if (retry) clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      listener?.close();
    };
  }, [code]);

  const title = view?.set.title ?? null;
  useEffect(() => {
    document.title = title || "Set";
  }, [title]);

  const { sets, hiddenBySet, arrangementsBySet, itemIds } = useMemo(() => {
    if (!view) return { sets: [], hiddenBySet: {}, arrangementsBySet: {}, itemIds: [] };
    const byId = new Map(view.set.items.map((i) => [i.id, publicItemToSet(i)]));
    const ordered = view.set.entries
      .map((e) => byId.get(e.item_id))
      .filter((s): s is PhytoSet => !!s);
    const unique = [...new Map(ordered.map((s) => [s.id, s])).values()];
    const { hidden, arranged } = publicSections(view.set);
    return {
      sets: unique.map(toPhoneSet),
      hiddenBySet: hidden,
      arrangementsBySet: arranged,
      itemIds: unique.map((s) => s.id),
    };
  }, [view]);

  const isSignedIn = useIsSignedIn();
  const localGatherings = useLibrary((s) => s.gatherings ?? NO_GATHERINGS);
  const ownId =
    PHONE_UI && isSignedIn && isLive && title !== null
      ? ownLiveGathering(localGatherings, (id) => isLiveNow(localGatherings[id]), title, itemIds)
      : null;

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-white">
        <p className="text-sm opacity-50">Loading…</p>
      </div>
    );
  }

  if (status === "not-found") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-white">
        <p>This link has been switched off.</p>
      </div>
    );
  }

  if (sets.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-white">
        <p>This set hasn&apos;t started yet!</p>
      </div>
    );
  }

  return (
    <PhoneViewer
      sets={sets}
      hiddenBySet={hiddenBySet}
      arrangementsBySet={arrangementsBySet}
      activeId={isLive ? liveSetId : null}
      menuExtra={PHONE_UI ? <LinkAccountMenu ownId={ownId} /> : undefined}
    />
  );
}

/**
 * The live link's menu, under QR Code (test builds): Sign in; or, signed in,
 * Edit when it's your live gathering, else which account you're in
 * and Sign out.
 */
function LinkAccountMenu({ ownId }: { ownId: string | null }) {
  const isSignedIn = useIsSignedIn();
  const email = useUserEmail();
  const phone = usePhoneLayout() === true;
  const navigate = useNavigate();
  const BTN =
    "mt-2 block w-full rounded-lg border border-current/40 px-3 pb-[7px] pt-[5px] text-center text-[10px] uppercase tracking-wider transition";
  const here = typeof window !== "undefined" ? window.location.pathname : "/";
  if (!isSignedIn) {
    return (
      <Link to="/login" search={{ next: here }} className={BTN} style={MONO}>
        Sign in
      </Link>
    );
  }
  if (ownId) {
    // Edit and Home share one row, each half the width.
    const ROW_BTN = BTN.replace("mt-2 block w-full", "flex-1");
    return (
      <div className="mt-2 flex gap-1.5">
        <button
          type="button"
          onClick={() => {
            // The edit page's back arrow returns here.
            try {
              sessionStorage.setItem("phyto:link-back", here);
            } catch {
              // No storage: the edit page simply has no back arrow.
            }
            navigate({ to: "/present", search: { gathering: ownId, link: true } });
          }}
          className={ROW_BTN}
          style={MONO}
        >
          Edit
        </button>
        <Link to="/" className={ROW_BTN} style={MONO}>
          Home
        </Link>
      </div>
    );
  }
  // Sign out, then which account you're in under it. On a phone, signing
  // out here clears the phone like Settings' Sign out does.
  return (
    <div className="text-center" style={MONO}>
      <button
        type="button"
        onClick={() => void (phone ? signOutAndClearDevice() : signOut())}
        className={BTN}
        style={MONO}
      >
        Sign out
      </button>
      <div className="mt-2 truncate text-[10px] uppercase tracking-wider opacity-60">{email}</div>
    </div>
  );
}

const MONO = { fontFamily: "'Space Mono', monospace" } as const;
