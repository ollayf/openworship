import type { Session } from "@/lib/authStore";
import type { Gathering, Set as PhytoSet } from "@/lib/types";

export const USER_ID = "00000000-0000-4000-8000-000000000001";

export const fakeSession = {
  user: { id: USER_ID, email: "test@example.com" },
  access_token: "test-token",
} as unknown as Session;

let seq = 0;

export function makeSet(overrides: Partial<PhytoSet> = {}): PhytoSet {
  seq += 1;
  return {
    id: crypto.randomUUID(),
    name: `Set ${seq}`,
    kind: "song",
    slides: [{ id: `slide-${seq}`, kind: "lyric", lines: ["Amazing grace"] }],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

export function makeGathering(overrides: Partial<Gathering> = {}): Gathering {
  seq += 1;
  return {
    id: crypto.randomUUID(),
    name: `Gathering ${seq}`,
    setIds: [],
    share_token: `token-${seq}`,
    is_live: false,
    live_started_at: null,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

/** A set as its Supabase `sets` row, matching toSupabaseSet's shape. */
