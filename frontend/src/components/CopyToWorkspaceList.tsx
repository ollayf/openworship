import { useEffect, useState } from "react";
import { ToggleAddButton } from "@/components/ToggleAddButton";
import { useLibrary } from "@/lib/store";
import { personalWorkspace, useWorkspaces } from "@/lib/workspaces";

export function CopyToWorkspaceList({ open, setIds }: { open: boolean; setIds: string[] }) {
  const me = useWorkspaces((s) => s.me);
  const activeWorkspace = useLibrary((s) => s.activeWorkspace);
  const copySetsToWorkspace = useLibrary((s) => s.copySetsToWorkspace);
  const [copied, setCopied] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCopied({});
    setDone(null);
  }, [open]);

  const activeId =
    activeWorkspace === "personal" ? (personalWorkspace(me)?.id ?? null) : activeWorkspace;
  const targets = (me?.workspaces ?? []).filter((w) => w.id !== activeId);

  const copy = async (id: string, name: string) => {
    if (busy || setIds.length === 0) return;
    setBusy(id);
    setDone(null);
    const n = await copySetsToWorkspace(setIds, id);
    setBusy(null);
    if (n > 0) {
      setCopied((c) => ({ ...c, [id]: true }));
      setDone(`Copied ${n} item${n === 1 ? "" : "s"} to ${name}.`);
    }
  };

  if (targets.length === 0) {
    return (
      <p className="mono mt-6 text-[10px] uppercase tracking-wider text-muted-foreground">
        Create a group to copy items into it.
      </p>
    );
  }

  return (
    <div className="mt-6">
      <div className="mono mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">
        Copy to
      </div>
      <ul className="space-y-2">
        {targets.map((w) => {
          const name = w.kind === "personal" ? "Personal" : w.name;
          return (
            <li key={w.id} className="flex items-center gap-2">
              <span className="mono flex-1 truncate text-sm">{name}</span>
              <ToggleAddButton
                on={!!copied[w.id]}
                disabled={busy !== null}
                onClick={() => copy(w.id, name)}
                addLabel={`Copy to ${name}`}
                onLabel={`Copied to ${name} (click to copy again)`}
              />
            </li>
          );
        })}
      </ul>
      {done && (
        <p className="mono mt-2 text-[10px] uppercase tracking-wider text-muted-foreground">
          {done}
        </p>
      )}
    </div>
  );
}
