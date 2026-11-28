import { useLibrary } from "@/lib/store";
import { personalWorkspace, useWorkspaces } from "@/lib/workspaces";

export function useActiveWorkspaceId(): string | null {
  const me = useWorkspaces((s) => s.me);
  const active = useLibrary((s) => s.activeWorkspace);
  return active === "personal" ? (personalWorkspace(me)?.id ?? null) : active;
}
