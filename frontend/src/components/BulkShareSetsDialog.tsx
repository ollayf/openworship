import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { CopyToWorkspaceList } from "@/components/CopyToWorkspaceList";
import type { MyGroup } from "@/lib/workspaces";

export function BulkShareSetsDialog({
  open,
  onOpenChange,
  setIds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  setIds: string[];
  sets?: { id: string; groupIds?: string[] }[];
  onShared?: () => void;
  groups?: MyGroup[];
  onShareToGroup?: (groupId: string) => Promise<void>;
  onRemoveFromGroup?: (groupId: string) => Promise<void>;
}) {
  const label = `${setIds.length} set${setIds.length === 1 ? "" : "s"}`;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 rounded-3xl p-8" aria-describedby={undefined}>
        <DialogTitle className="text-2xl font-normal leading-tight">Share {label}!</DialogTitle>
        <p className="mono mt-2 text-[10px] uppercase tracking-wider text-muted-foreground">
          Copy them into another workspace. Each copy is that workspace's own.
        </p>
        <CopyToWorkspaceList open={open} setIds={setIds} />
      </DialogContent>
    </Dialog>
  );
}
