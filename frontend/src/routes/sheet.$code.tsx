import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { signOut } from "@/lib/auth";
import { signOutAndClearDevice } from "@/lib/account";
import { usePhoneLayout } from "@/hooks/use-phone-layout";
import { isLiveNow } from "@/lib/live-session";
import { PhoneViewer } from "@/components/PhoneViewer";
import { useLibrary } from "@/lib/store";
import { useIsSignedIn, useUserEmail } from "@/lib/authStore";
import { NO_GATHERINGS, ownLiveGathering, PHONE_UI } from "@/lib/phone-layout";
import { usePublicFollow } from "@/hooks/use-public-follow";
import { FollowerMessage } from "@/components/FollowerViewer";
import { useFollowerSets } from "@/hooks/use-follower-sets";
import { EMPTY_SET, LINK_ENDED } from "@/lib/live-words";
import { ViewEntryButtons } from "@/components/PhoneViews";
import { useGoToView, useHandheld, useViewEntries } from "@/hooks/use-phone-views";

export const Route = createFileRoute("/sheet/$code")({
  head: () => ({
    meta: [{ name: "robots", content: "noindex" }],
  }),
  component: Sheet,
});

function Sheet() {
  const { code } = Route.useParams();
  const { status, view, liveSetId, liveSlide, isLive } = usePublicFollow(
    `/public/sheet/${encodeURIComponent(code)}`,
  );

  const title = view?.set.title ?? null;
  useEffect(() => {
    document.title = title || "Set";
  }, [title]);

  const { sets, hiddenBySet, arrangementsBySet, itemIds } = useFollowerSets(view?.set);

  const isSignedIn = useIsSignedIn();
  const localGatherings = useLibrary((s) => s.gatherings ?? NO_GATHERINGS);
  const ownId =
    PHONE_UI && isSignedIn && isLive && title !== null
      ? ownLiveGathering(localGatherings, (id) => isLiveNow(localGatherings[id]), title, itemIds)
      : null;
  const handheld = useHandheld();
  const views = useViewEntries("sheet", view?.codes ?? null, PHONE_UI && handheld && isLive);
  const goTo = useGoToView();

  if (status === "loading") {
    return (
      <FollowerMessage>
        <p className="text-sm opacity-50">Loading…</p>
      </FollowerMessage>
    );
  }

  if (status === "not-found") {
    return <FollowerMessage>{LINK_ENDED}</FollowerMessage>;
  }

  if (sets.length === 0) {
    return <FollowerMessage>{EMPTY_SET}</FollowerMessage>;
  }

  return (
    <PhoneViewer
      sets={sets}
      hiddenBySet={hiddenBySet}
      arrangementsBySet={arrangementsBySet}
      activeId={isLive ? liveSetId : null}
      liveSlideId={isLive ? liveSlide.id : null}
      liveSlideOcc={liveSlide.occ}
      pins
      menuExtra={PHONE_UI ? <LinkAccountMenu ownId={ownId} /> : undefined}
      menuViews={views.length ? <ViewEntryButtons entries={views} onPick={goTo} /> : undefined}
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
