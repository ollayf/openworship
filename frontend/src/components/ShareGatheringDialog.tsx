import { useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Check, Copy, Share2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useControl } from "@/lib/live-control";

export const SHEET_LINK_WHAT =
  "For Followers: the whole set with chords, on their own phone, following along.";
export const PROJECTION_LINK_WHAT = "For a Screen: the current slide only, on a projector or a TV.";
export const LINKS_LAST =
  "Both links work until you press End session, or after four hours without a slide change. Presenting again gives new links.";

function LinkBlock({
  name,
  what,
  url,
  phone,
}: {
  name: "Sheet link" | "Projection link";
  what: string;
  url: string;
  phone: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const canShare = phone && typeof navigator !== "undefined" && !!navigator.share;
  return (
    <section aria-label={name} className="flex min-w-0 flex-col items-center gap-4">
      <div className="w-full">
        <h3 className="text-xl font-normal leading-tight">{name}</h3>
        <p className="mono mt-1 text-[10px] uppercase leading-snug tracking-wider text-foreground/80">
          {what}
        </p>
      </div>
      <div className="rounded-2xl bg-white p-3">
        <QRCodeCanvas
          value={url}
          size={phone ? 180 : 150}
          fgColor="#212121"
          bgColor="#ffffff"
          aria-label={`${name} QR code`}
          role="img"
        />
      </div>
      <div className="flex w-full items-center overflow-hidden rounded-full border border-foreground">
        <span className="flex-1 truncate px-4 font-mono text-sm text-foreground">{url}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition hover:opacity-90"
          aria-label={`Copy ${name}`}
          title={`Copy ${name}`}
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
      {canShare && (
        <button
          type="button"
          onClick={() => navigator.share({ title: name, url }).catch(() => {})}
          className="mono w-full rounded-full bg-foreground py-3 text-xs uppercase tracking-wider text-background transition active:opacity-80"
          aria-label={`Share ${name}`}
        >
          Share
        </button>
      )}
    </section>
  );
}

export function ShareGatheringDialog({
  open,
  onOpenChange,
  gatheringName,
  sheetUrl,
  projectionUrl,
  phone = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gatheringName: string;
  sheetUrl: string;
  projectionUrl: string;
  phone?: boolean;
}) {
  const title = `Share ${gatheringName}`;
  const note = (
    <p className="mono mt-8 w-full text-[10px] uppercase leading-snug tracking-wider text-foreground/80">
      {LINKS_LAST}
    </p>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {phone ? (
        <DialogContent
          className="left-0 top-0 flex h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-y-auto rounded-none border-0 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] phone-sheet pt-[calc(env(safe-area-inset-top,0px)+4.5rem)] data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100"
          aria-describedby={undefined}
        >
          <DialogTitle className="text-2xl font-normal leading-tight">{title}</DialogTitle>
          <div className="mt-8 flex flex-col gap-12">
            <LinkBlock name="Sheet link" what={SHEET_LINK_WHAT} url={sheetUrl} phone />
            <LinkBlock
              name="Projection link"
              what={PROJECTION_LINK_WHAT}
              url={projectionUrl}
              phone
            />
          </div>
          {note}
        </DialogContent>
      ) : (
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] w-[min(48rem,calc(100vw-2rem))] max-w-none gap-0 overflow-y-auto rounded-3xl p-8"
          aria-describedby={undefined}
        >
          <DialogTitle className="truncate pr-8 text-2xl font-normal leading-tight">
            {title}
          </DialogTitle>
          <div className="mt-8 grid grid-cols-1 gap-10 sm:grid-cols-2">
            <LinkBlock name="Sheet link" what={SHEET_LINK_WHAT} url={sheetUrl} phone={false} />
            <LinkBlock
              name="Projection link"
              what={PROJECTION_LINK_WHAT}
              url={projectionUrl}
              phone={false}
            />
          </div>
          {note}
        </DialogContent>
      )}
    </Dialog>
  );
}

export function PhoneShareButton({ gatheringName }: { gatheringName: string }) {
  const sheetUrl = useControl((s) => s.sheetUrl);
  const projectionUrl = useControl((s) => s.projectionUrl);
  const [open, setOpen] = useState(false);
  if (!sheetUrl || !projectionUrl) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Share"
        title="Share"
        className="pill flex h-8 w-8 shrink-0 items-center justify-center border border-foreground transition active:bg-foreground active:text-background"
      >
        <Share2 className="h-3.5 w-3.5" aria-hidden />
      </button>
      <ShareGatheringDialog
        phone
        open={open}
        onOpenChange={setOpen}
        gatheringName={gatheringName}
        sheetUrl={sheetUrl}
        projectionUrl={projectionUrl}
      />
    </>
  );
}
