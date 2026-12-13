import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { get } from "@/api/client";
import type { JoinOut } from "@/api/types";
import { useIsSignedIn } from "@/lib/authStore";
import { viewEntries, type PhoneView, type ViewCodes, type ViewEntry } from "@/lib/phone-views";
import { isHandheld, screenDevice } from "@/lib/screen-device";

export function useHandheld(): boolean {
  const [handheld, setHandheld] = useState(false);
  useEffect(() => {
    setHandheld(isHandheld(screenDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0)));
  }, []);
  return handheld;
}

function useMayControl(join: string | null, signedIn: boolean): boolean | null {
  const [answer, setAnswer] = useState<{ join: string; may: boolean } | null>(null);
  useEffect(() => {
    if (!join || !signedIn) return;
    let stopped = false;
    get<JoinOut>(`/live/join/${encodeURIComponent(join)}`).then(
      (j) => !stopped && setAnswer({ join, may: j.may_control }),
      () => !stopped && setAnswer({ join, may: false }),
    );
    return () => {
      stopped = true;
    };
  }, [join, signedIn]);
  return answer?.join === join ? answer.may : null;
}

export function useViewEntries(
  on: PhoneView,
  codes: ViewCodes | null,
  enabled: boolean,
): ViewEntry[] {
  const signedIn = useIsSignedIn();
  const asks = enabled && on !== "remote" && signedIn;
  const mayControl = useMayControl(asks ? (codes?.join ?? null) : null, signedIn);
  return enabled ? viewEntries({ on, codes, signedIn, mayControl }) : [];
}

export function useGoToView(beforeLeave?: (entry: ViewEntry) => void) {
  const navigate = useNavigate();
  return (entry: ViewEntry) => {
    beforeLeave?.(entry);
    void navigate({ href: entry.href, replace: true });
  };
}
