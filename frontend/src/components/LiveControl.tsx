import { useState } from "react";
import { CircleStop, WifiOff } from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import { ApiError } from "@/api/client";
import { DissolveSlide } from "@/components/SlideView";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { endSession, justWatch, startAgain, takeControl, useControl } from "@/lib/live-control";
import { notify } from "@/lib/notice";
import {
  END_BODY,
  END_QUESTION,
  END_OFFLINE,
  OFFLINE_COMPUTER,
  OFFLINE_SHORT,
  QR_OFFLINE,
  OFFLINE_PHONE,
  SESSION_ENDED,
  VISITOR_LINE,
  askText,
  lostText,
} from "@/lib/live-words";
import { useLiveSlide } from "@/hooks/use-live-slide";
import { useLibrary } from "@/lib/store";
import { visibleVersions } from "@/lib/versions";

export function OfflineNote({ phone = false }: { phone?: boolean }) {
  const online = useControl((s) => s.online);
  const role = useControl((s) => s.role);
  if (online || role === "off") return null;
  if (!phone) {
    return (
      <span
        role="status"
        aria-label={OFFLINE_COMPUTER}
        title={OFFLINE_COMPUTER}
        className="pointer-events-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--brand-red)] px-3 py-1 text-[13px] leading-tight text-white"
      >
        <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
        <span className="xl:hidden">{OFFLINE_SHORT}</span>
        <span className="hidden xl:inline">{OFFLINE_COMPUTER}</span>
      </span>
    );
  }
  return (
    <span
      role="status"
      className="flex items-center justify-center gap-2 text-[var(--brand-red)]"
      title={OFFLINE_PHONE}
    >
      <WifiOff className="h-5 w-5 shrink-0" aria-hidden />
      <span className="mono text-[10px] uppercase leading-tight tracking-wider">
        {OFFLINE_PHONE}
      </span>
    </span>
  );
}

export function TakeControlDialog() {
  const role = useControl((s) => s.role);
  const slot = useControl((s) => s.slot);
  return (
    <AlertDialog open={role === "ask"}>
      <AlertDialogContent className="gap-0 rounded-3xl p-8">
        <AlertDialogTitle className="text-2xl font-normal leading-tight">
          {askText(slot)}
        </AlertDialogTitle>
        <AlertDialogDescription className="sr-only">
          Take control, or just watch what is on screen.
        </AlertDialogDescription>
        <div className="mt-8 flex gap-3">
          <button
            type="button"
            onClick={() => void takeControl()}
            className="mono uppercase flex-1 rounded-full bg-foreground py-2 text-sm text-background transition hover:opacity-90"
          >
            Take control
          </button>
          <button
            type="button"
            onClick={() => justWatch()}
            className="mono uppercase flex-1 rounded-full border border-foreground bg-transparent py-2 text-sm transition hover:bg-foreground hover:text-background"
          >
            Just watch
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function EndSessionButton({ compact = false }: { compact?: boolean }) {
  const role = useControl((s) => s.role);
  const liveId = useControl((s) => s.liveId);
  const online = useControl((s) => s.online);
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false);
  if (role !== "control" || !liveId) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => (online ? setAsking(true) : notify(END_OFFLINE))}
        aria-label="End session"
        aria-disabled={!online}
        title="End session"
        className={`pill mono uppercase flex shrink-0 items-center gap-2 border border-[var(--brand-red)] text-[var(--brand-red)] transition hover:bg-[var(--brand-red)] hover:text-[var(--brand-white)] active:bg-[var(--brand-red)] active:text-[var(--brand-white)] ${
          compact
            ? "h-8 px-3 text-[10px] tracking-wider"
            : "h-10 px-3 text-xs tracking-wider lg:px-4"
        } ${online ? "" : "opacity-40"}`}
      >
        <CircleStop className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden />
        <span className={compact ? "" : "hidden lg:inline"}>End session</span>
      </button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent className="gap-0 rounded-3xl p-8">
          <AlertDialogTitle className="text-2xl font-normal leading-tight">
            {END_QUESTION}
          </AlertDialogTitle>
          <AlertDialogDescription className="mt-4 text-base text-foreground">
            {END_BODY}
          </AlertDialogDescription>
          <div className="mt-8 flex gap-3">
            <button
              type="button"
              disabled={ending}
              onClick={async () => {
                if (!useControl.getState().online) {
                  setAsking(false);
                  notify(END_OFFLINE);
                  return;
                }
                setEnding(true);
                try {
                  await endSession();
                  setAsking(false);
                } catch (e) {
                  if (e instanceof ApiError && e.status === 0) {
                    setAsking(false);
                    notify(END_OFFLINE);
                    return;
                  }
                  notify(e instanceof Error ? e.message : "Couldn't end the session", "error");
                } finally {
                  setEnding(false);
                }
              }}
              className="mono uppercase flex-1 rounded-full bg-[var(--brand-red)] py-2 text-sm text-[var(--brand-white)] transition hover:opacity-90 disabled:opacity-40"
            >
              End session
            </button>
            <button
              type="button"
              onClick={() => setAsking(false)}
              className="mono uppercase flex-1 rounded-full border border-foreground bg-transparent py-2 text-sm transition hover:bg-foreground hover:text-background"
            >
              Cancel
            </button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function JoinQr({ signedIn }: { signedIn: boolean }) {
  const role = useControl((s) => s.role);
  const joinUrl = useControl((s) => s.joinUrl);
  const held = useControl((s) => s.held);
  const slot = useControl((s) => s.slot);
  const online = useControl((s) => s.online);
  if (!signedIn) {
    return (
      <div className="border-b border-foreground pb-4">
        <div className="mono mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">
          Control from your phone
        </div>
        <p className="text-sm leading-snug">{VISITOR_LINE}</p>
      </div>
    );
  }
  if (role === "ended") {
    return (
      <div className="border-b border-foreground pb-4">
        <div className="mono mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">
          Control from your phone
        </div>
        <p className="text-sm leading-snug">{SESSION_ENDED}</p>
        <button
          type="button"
          onClick={() => startAgain()}
          className="pill mono uppercase mt-3 flex h-9 items-center border border-foreground px-4 text-xs tracking-wider transition hover:bg-foreground hover:text-background"
        >
          Start again
        </button>
      </div>
    );
  }
  if (slot !== "computer" || (role !== "control" && role !== "starting")) return null;
  return (
    <div className="border-b border-foreground pb-4">
      <div className="mono mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">
        Control from your phone
      </div>
      <div className="flex items-center gap-3">
        <div className={`shrink-0 rounded-xl bg-white p-2 ${online ? "" : "opacity-30"}`}>
          {joinUrl ? (
            <QRCodeCanvas
              value={joinUrl}
              size={112}
              fgColor="#212121"
              bgColor="#ffffff"
              aria-label="QR code to control from your phone"
              role="img"
              data-join-url={joinUrl}
            />
          ) : (
            <div className="h-[112px] w-[112px]" aria-hidden />
          )}
        </div>
        <p className="mono text-[10px] uppercase leading-snug tracking-wider text-muted-foreground">
          {!online
            ? QR_OFFLINE
            : !joinUrl
              ? "Connecting"
              : held.includes("phone")
                ? "A phone is controlling"
                : "Scan to change slides from your phone"}
        </p>
      </div>
    </div>
  );
}

export function WatchView({ phone = false }: { phone?: boolean }) {
  const role = useControl((s) => s.role);
  const slot = useControl((s) => s.slot);
  const fadeMs = useLibrary((s) => s.fadeMs);
  const { live, liveSet, slide, template } = useLiveSlide();
  const lost = role === "lost";
  return (
    <div className={`flex flex-col items-center gap-6 ${phone ? "px-4 py-6" : "px-10 py-10"}`}>
      <div className="flex min-h-10 flex-wrap items-center justify-center gap-3 text-center">
        {lost && <p className="text-xl leading-tight">{lostText(slot)}</p>}
        {role !== "ask" && (
          <button
            type="button"
            onClick={() => void takeControl()}
            className="pill mono uppercase flex h-10 items-center border border-foreground px-5 text-xs tracking-wider transition hover:bg-foreground hover:text-background active:bg-foreground active:text-background"
          >
            {lost ? "Take control back" : "Take control"}
          </button>
        )}
      </div>
      <div
        className={`relative w-full overflow-hidden rounded-lg bg-[var(--brand-black)] ${phone ? "" : "max-w-5xl"}`}
      >
        <DissolveSlide
          slide={live.clear ? null : slide}
          versions={visibleVersions(liveSet)}
          variant="preview"
          durationMs={fadeMs}
          refreshKey={live.refresh}
          template={template}
          playbackEnabled={false}
        />
        <div
          className="pointer-events-none absolute inset-0 bg-black"
          style={{ opacity: live.blackout ? 1 : 0 }}
        />
      </div>
    </div>
  );
}
