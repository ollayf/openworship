import type { Set as PhytoSet } from "@/lib/types";

export interface SetAudience {
  groups: string[];
  people: string[];
  owner: string | null;
  languages: Record<string, string>;
}

const NOBODY: SetAudience = { groups: [], people: [], owner: null, languages: {} };

export function useSetAudience(
  _set: Pick<PhytoSet, "id"> | null | undefined,
  _refreshKey?: unknown,
  _excludeGroupId?: string | null,
): SetAudience {
  return NOBODY;
}

export function audienceLabel(a: SetAudience): string {
  const names = [...a.groups, ...a.people];
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
