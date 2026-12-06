import { useCallback, useEffect } from "react";
import { ensureSetLink, setMeta, switchOffSetLink } from "@/lib/library-api";
import { liveSessionOf, useLibrary } from "@/lib/store";
import { useIsSignedIn } from "@/lib/authStore";
import { notify } from "@/lib/notice";

const inflight = new Map<string, Promise<void>>();

function adoptCode(gatheringId: string, code: string, url: string | null) {
  const meta = setMeta.get(gatheringId);
  if (meta) meta.link = url ? { code, url } : null;
  useLibrary.setState((s) => {
    const g = s.gatherings[gatheringId];
    if (!g || g.share_token === code) return s;
    return { gatherings: { ...s.gatherings, [gatheringId]: { ...g, share_token: code } } };
  });
}

function provision(gatheringId: string, replace = false): Promise<void> {
  const key = `${gatheringId}:${replace}`;
  let p = inflight.get(key);
  if (!p) {
    p = ensureSetLink(gatheringId, replace)
      .then((link) => adoptCode(gatheringId, link.code, link.url))
      .catch((e) => {
        notify(e instanceof Error ? e.message : "Couldn't switch the link on", "error");
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

export async function switchOffLink(setId: string): Promise<void> {
  await switchOffSetLink(setId);
  adoptCode(setId, "", null);
}

export function useSetLink({
  gatheringId,
  enabled,
}: {
  gatheringId: string | null;
  enabled: boolean;
}): {
  slug: string;
  canCustomize: boolean;
  screenUrl: string;
  turnOn?: () => Promise<void>;
  turnOff?: () => Promise<void>;
  renew?: () => Promise<void>;
  save?: undefined;
} {
  const signedIn = useIsSignedIn();
  const code = useLibrary((s) =>
    gatheringId ? (s.gatherings[gatheringId]?.share_token ?? "") : "",
  );
  const live = useLibrary((s) =>
    gatheringId
      ? `${s.gatherings[gatheringId]?.is_live}:${s.gatherings[gatheringId]?.live_started_at}`
      : "",
  );

  useEffect(() => {
    if (!enabled || !signedIn || !gatheringId) return;
    void useLibrary.getState().refreshLiveState?.();
  }, [enabled, signedIn, gatheringId]);

  const turnOn = useCallback(async () => {
    if (!gatheringId) return;
    await provision(gatheringId);
  }, [gatheringId]);

  const turnOff = useCallback(async () => {
    if (!gatheringId) return;
    try {
      await switchOffSetLink(gatheringId);
      adoptCode(gatheringId, "", null);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't switch the link off", "error");
    }
  }, [gatheringId]);

  const renew = useCallback(async () => {
    if (!gatheringId) return;
    await provision(gatheringId, true);
  }, [gatheringId]);

  void live;
  const session = gatheringId ? liveSessionOf(gatheringId) : null;
  return {
    slug: code,
    canCustomize: false,
    screenUrl: session?.screen_url ?? "",
    turnOn: gatheringId && signedIn ? turnOn : undefined,
    turnOff: gatheringId && signedIn ? turnOff : undefined,
    renew: gatheringId && signedIn ? renew : undefined,
  };
}
