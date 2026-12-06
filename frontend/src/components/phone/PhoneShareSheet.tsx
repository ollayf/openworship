import { useNavigate } from "@tanstack/react-router";
import { useSetLink } from "@/hooks/use-set-link";
import { liveLinkUrl } from "@/lib/share-origin";
import { ShareGatheringDialog } from "@/components/ShareGatheringDialog";
import { useSessionLost } from "@/lib/session-lost";
import { useIsSignedIn } from "@/lib/authStore";
import { isLiveNow } from "@/lib/live-session";
import { useLibrary } from "@/lib/store";

/**
 * Go live / Share for one gathering on the phone: the desktop dialog's flow
 * (Go Live circle, then QR code and link) as a full-screen sheet. `step`
 * "confirm" opens on the Go Live circle, "share" on the link.
 */
export function PhoneShareSheet({
  gatheringId,
  step,
  onClose,
}: {
  gatheringId: string;
  step: "confirm" | "share" | null;
  onClose: () => void;
}) {
  const g = useLibrary((s) => s.gatherings[gatheringId]);
  const goLive = useLibrary((s) => s.goLive);
  const endSession = useLibrary((s) => s.endSession);
  const isSignedIn = useIsSignedIn();
  const navigate = useNavigate();
  const open = step !== null;
  const share = useSetLink({ gatheringId, enabled: open });
  if (!g) return null;
  const isLive = g.is_live === null ? null : isLiveNow(g);
  return (
    <ShareGatheringDialog
      phone
      showPreview={false}
      open={open}
      onOpenChange={(o) => !o && onClose()}
      step={step ?? "share"}
      onGoLive={async () => {
        if (!isSignedIn) {
          onClose();
          useSessionLost.getState().prompt();
          return;
        }
        await goLive(gatheringId);
      }}
      onEndSession={() => void endSession(gatheringId)}
      gatheringId={gatheringId}
      shareUrl={share.slug ? liveLinkUrl(share.slug) : ""}
      gatheringName={g.name}
      isLive={isLive}
      screenUrl={share.screenUrl}
      onTurnOn={share.turnOn}
      onTurnOff={share.turnOff}
      onRenew={share.renew}
      onPresent={
        isLive
          ? () => {
              onClose();
              void navigate({ to: "/", search: { tab: "present" } });
            }
          : undefined
      }
    />
  );
}
