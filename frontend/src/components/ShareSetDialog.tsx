import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { CopyToWorkspaceList } from "@/components/CopyToWorkspaceList";
import type { MyGroup } from "@/lib/workspaces";

export function ShareSetDialog({
  open,
  onOpenChange,
  setId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  setId: string;
  setName: string;
  groups?: MyGroup[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 rounded-3xl p-8" aria-describedby={undefined}>
        <DialogTitle className="text-2xl font-normal leading-tight">Share this item</DialogTitle>
        <p className="mono mt-2 text-[10px] uppercase tracking-wider text-muted-foreground">
          Copy it into another workspace. The copy is that workspace's own, so changes to one don't
          change the other.
        </p>
        <CopyToWorkspaceList open={open} setIds={[setId]} />
      </DialogContent>
    </Dialog>
  );
}
