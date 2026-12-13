import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ApiError, get } from "@/api/client";
import type { JoinOut } from "@/api/types";
import { useIsSignedIn } from "@/lib/authStore";
import { useControl } from "@/lib/live-control";
import {
  codeOf,
  viewEntries,
  type PhoneView,
  type ViewCodes,
  type ViewEntry,
} from "@/lib/phone-views";
import { handheldDevice } from "@/lib/device";

export function useHandheld(): boolean {
  const [handheld, setHandheld] = useState(false);
  useEffect(() => {
    setHandheld(handheldDevice());
  }, []);
  return handheld;
}

export const MAY_CONTROL_RETRY_MS = 5000;

function useMayControl(join: string | null, signedIn: boolean): boolean | null {
  const [answer, setAnswer] = useState<{ join: string; may: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!join || !signedIn) return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    get<JoinOut>(`/live/join/${encodeURIComponent(join)}`).then(
      (j) => !stopped && setAnswer({ join, may: j.may_control }),
      (e) => {
        if (stopped) return;
        if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
          setAnswer({ join, may: false });
        } else {
          retry = setTimeout(() => setAttempt((n) => n + 1), MAY_CONTROL_RETRY_MS);
        }
      },
    );
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
    };
  }, [join, signedIn, attempt]);
  return answer?.join === join ? answer.may : null;
}

export function useLiveCodes(): ViewCodes | null {
  const projection = codeOf(useControl((s) => s.projectionUrl));
  const sheet = codeOf(useControl((s) => s.sheetUrl));
  const join = codeOf(useControl((s) => s.joinUrl));
  return projection && sheet && join ? { projection, sheet, join } : null;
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
    void navigate({ href: entry.href, replace: !entry.href.startsWith("/login") });
  };
}
