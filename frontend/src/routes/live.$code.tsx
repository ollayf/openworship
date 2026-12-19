import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ApiError, get } from "@/api/client";
import type { JoinOut } from "@/api/types";
import { APP_NAME } from "@/lib/appConfig";
import { useAuthStore } from "@/lib/authStore";
import { isTablet } from "@/lib/native-app";
import { phoneLayoutFor } from "@/lib/phone-layout";
import { useRemote } from "@/lib/remote-client";
import { useLibrary } from "@/lib/store";
import { EMPTY_SET, SESSION_ENDED } from "@/lib/live-words";
import { usePublicFollow } from "@/hooks/use-public-follow";
import { useFollowerSets } from "@/hooks/use-follower-sets";
import { FollowerMessage } from "@/components/FollowerViewer";
import { PhoneViewer } from "@/components/PhoneViewer";
import { ViewEntryButtons } from "@/components/PhoneViews";
import { useGoToView, useHandheld, useViewEntries } from "@/hooks/use-phone-views";

export const Route = createFileRoute("/live/$code")({
  head: () => ({
    meta: [{ title: APP_NAME }, { name: "robots", content: "noindex" }],
  }),
  component: LivePage,
});

function LivePage() {
  const { code } = Route.useParams();
  const session = useAuthStore((s) => s.session);
  const authLoading = useAuthStore((s) => s.isLoading);
  const [mode, setMode] = useState<"checking" | "follow" | "ended">("checking");
  const navigate = useNavigate();

  useEffect(() => {
    if (authLoading) return;
    if (!session) {
      setMode("follow");
      return;
    }
    let stopped = false;
    void (async () => {
      let join: JoinOut;
      try {
        join = await get<JoinOut>(`/live/join/${encodeURIComponent(code)}`);
      } catch (e) {
        if (!stopped) setMode(e instanceof ApiError && e.status === 404 ? "ended" : "follow");
        return;
      }
      if (stopped) return;
      if (!join.may_control) {
        setMode("follow");
        return;
      }
      const lib = useLibrary.getState();
      if (!lib.groups.length) await lib.loadGroups().catch(() => {});
      const inGroup = useLibrary.getState().groups.some((g) => g.id === join.workspace_id);
      const want = inGroup ? join.workspace_id : "personal";
      if (useLibrary.getState().activeWorkspace !== want) {
        await useLibrary.getState().setActiveWorkspace(want);
      } else if (!useLibrary.getState().gatherings[join.set_id]) {
        await useLibrary.getState().refreshLibrary();
      }
      if (stopped) return;
      if (phoneLayoutFor(window.innerWidth, isTablet())) {
        useRemote.getState().start(join.set_id);
        navigate({ to: "/", search: { tab: "present" }, replace: true });
      } else {
        navigate({ to: "/present", search: { gathering: join.set_id }, replace: true });
      }
    })();
    return () => {
      stopped = true;
    };
  }, [code, session, authLoading, navigate]);

  if (mode === "ended") return <FollowerMessage>{SESSION_ENDED}</FollowerMessage>;
  if (mode === "checking") {
    return (
      <FollowerMessage>
        <p className="text-sm opacity-50">Loading…</p>
      </FollowerMessage>
    );
  }
  return <SessionFollower code={code} signedIn={!!session} />;
}

function SessionFollower({ code, signedIn }: { code: string; signedIn: boolean }) {
  const { status, view, liveSetId, liveSlide } = usePublicFollow(
    `/public/live/${encodeURIComponent(code)}`,
  );
  const { sets, hiddenBySet, arrangementsBySet } = useFollowerSets(view?.set);
  const handheld = useHandheld();
  const views = useViewEntries("sheet", view?.codes ?? null, handheld);
  const goTo = useGoToView();
  const title = view?.set.title ?? null;
  useEffect(() => {
    document.title = title || "Set";
  }, [title]);

  if (status === "loading") {
    return (
      <FollowerMessage>
        <p className="text-sm opacity-50">Loading…</p>
      </FollowerMessage>
    );
  }
  if (status === "not-found") return <FollowerMessage>{SESSION_ENDED}</FollowerMessage>;
  if (sets.length === 0) return <FollowerMessage>{EMPTY_SET}</FollowerMessage>;
  return (
    <>
      <PhoneViewer
        sets={sets}
        hiddenBySet={hiddenBySet}
        arrangementsBySet={arrangementsBySet}
        activeId={liveSetId}
        liveSlideId={liveSlide.id}
        liveSlideOcc={liveSlide.occ}
        pins
        menuViews={views.length ? <ViewEntryButtons entries={views} onPick={goTo} /> : undefined}
      />
      {!signedIn && (
        <Link
          to="/login"
          search={{ next: `/live/${code}` }}
          className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-3 z-40 rounded-full border border-current/40 bg-black/70 px-3 pb-[5px] pt-[3px] text-[10px] uppercase tracking-wider text-white backdrop-blur transition hover:border-white"
          style={{ fontFamily: "'Space Mono', monospace" }}
        >
          Sign in to control
        </Link>
      )}
    </>
  );
}
