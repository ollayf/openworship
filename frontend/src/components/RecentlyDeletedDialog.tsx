import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useActiveWorkspaceId } from "@/hooks/use-active-workspace-id";
import { daysLeft, fetchDeleted, restoreDeleted, type DeletedRow } from "@/lib/trash";

const KIND_LABEL: Record<string, string> = {
  song: "Song",
  scripture: "Scripture",
  media: "Media",
  message: "Message",
};

export function RecentlyDeletedDialog({
  open,
  onOpenChange,
  phone = false,
  workspaceId: forWorkspace,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phone?: boolean;
  workspaceId?: string;
}) {
  const active = useActiveWorkspaceId();
  const workspaceId = forWorkspace ?? active;
  const [rows, setRows] = useState<DeletedRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !workspaceId) return;
    setRows(null);
    setFailed(false);
    void fetchDeleted(workspaceId).then((r) => {
      if (r) setRows(r);
      else setFailed(true);
    });
  }, [open, workspaceId]);

  const restore = async (row: DeletedRow) => {
    setBusy(row.id);
    const ok = await restoreDeleted(row);
    setBusy(null);
    if (ok) setRows((prev) => (prev ?? []).filter((r) => r.id !== row.id));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          phone
            ? "left-0 top-0 flex h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-y-auto rounded-none border-0 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[calc(env(safe-area-inset-top,0px)+1.5rem)] data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100"
            : "gap-0 rounded-3xl p-8"
        }
        aria-describedby={undefined}
      >
        <DialogTitle className="text-2xl font-normal leading-tight">Recently deleted</DialogTitle>
        <p className="mono mt-2 text-[10px] uppercase tracking-wider text-muted-foreground">
          Deleted items and sets can be restored for 30 days.
        </p>
        <div className="catalogue-scroll mt-6 max-h-[60vh] overflow-y-auto pr-1">
          {failed ? (
            <p className="mono text-[10px] uppercase tracking-wider text-[var(--brand-red)]">
              Couldn&apos;t load. Try again.
            </p>
          ) : rows === null ? (
            <p className="mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Loading
            </p>
          ) : rows.length === 0 ? (
            <p className="mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Nothing deleted in the last 30 days.
            </p>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={`${r.kind}-${r.id}`} className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="mono truncate text-sm">
                      {r.title || (r.kind === "set" ? "Untitled set" : "Untitled item")}
                    </div>
                    <div className="mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      {r.kind === "set" ? "Set" : (KIND_LABEL[r.itemKind] ?? "Item")} ·{" "}
                      {daysLeft(r.deletedAt)} day{daysLeft(r.deletedAt) === 1 ? "" : "s"} left
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => restore(r)}
                    className="mono uppercase shrink-0 rounded-full border border-foreground px-4 py-1.5 text-xs tracking-wider transition hover:bg-foreground hover:text-background disabled:opacity-40"
                  >
                    {busy === r.id ? "Restoring" : "Restore"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
