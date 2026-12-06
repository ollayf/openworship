import { get, post } from "@/api/client";
import type { ItemOut, SetOut } from "@/api/types";
import { notify } from "./notice";
import { useLibrary } from "./store";

export type DeletedRow =
  | { kind: "item"; id: string; title: string; itemKind: ItemOut["kind"]; deletedAt: string }
  | { kind: "set"; id: string; title: string; deletedAt: string };

export const TRASH_DAYS = 30;

export function restoreNote(count = 1): string {
  return `You can restore ${count === 1 ? "it" : "them"} from Recently deleted for ${TRASH_DAYS} days.`;
}

export async function fetchDeleted(workspaceId: string): Promise<DeletedRow[] | null> {
  try {
    const [items, sets] = await Promise.all([
      get<ItemOut[]>(`/workspaces/${workspaceId}/trash/items`),
      get<SetOut[]>(`/workspaces/${workspaceId}/trash/sets`),
    ]);
    const rows: DeletedRow[] = [
      ...sets.map((s) => ({
        kind: "set" as const,
        id: s.id,
        title: s.title,
        deletedAt: s.deleted_at ?? s.updated_at,
      })),
      ...items.map((i) => ({
        kind: "item" as const,
        id: i.id,
        title: i.title,
        itemKind: i.kind,
        deletedAt: i.deleted_at ?? i.updated_at,
      })),
    ];
    return rows.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  } catch {
    return null;
  }
}

export async function restoreDeleted(row: DeletedRow): Promise<boolean> {
  try {
    await post(`/${row.kind === "item" ? "items" : "sets"}/${row.id}/restore`);
    await useLibrary.getState().refreshLibrary();
    return true;
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't restore it", "error");
    return false;
  }
}

export function daysLeft(deletedAt: string, now = Date.now()): number {
  const ms = Date.parse(deletedAt) + TRASH_DAYS * 86_400_000 - now;
  return Math.max(0, Math.ceil(ms / 86_400_000));
}
