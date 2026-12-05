export type AddedBy = { addedById?: string | null; addedBy?: string | null };

export function addedByLabel(row: AddedBy, viewerId: string | null | undefined): string {
  if (row.addedById === undefined || (viewerId && row.addedById === viewerId)) return "you";
  return row.addedBy || "someone";
}
