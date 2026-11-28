import { useLibrary, useGatheringSections } from "@/lib/store";
import { useAuthStore } from "@/lib/authStore";
import type { Gathering, Set as PhytoSet } from "@/lib/types";

function order<T extends { createdAt: number }>(rec: Record<string, T>) {
  return Object.keys(rec).sort((a, b) => (rec[b].createdAt ?? 0) - (rec[a].createdAt ?? 0));
}

function putSets(rows: PhytoSet[]) {
  useLibrary.setState((s) => {
    const sets = { ...s.sets };
    for (const r of rows) sets[r.id] = r;
    return { sets, order: order(sets), libraryLoaded: true };
  });
}

function putGatherings(rows: Gathering[]) {
  useLibrary.setState((s) => {
    const gatherings = { ...s.gatherings };
    for (const r of rows) gatherings[r.id] = r;
    return { gatherings, gatheringOrder: order(gatherings) };
  });
}

export const db = {
  sets: {
    put: async (r: PhytoSet) => putSets([r]),
    add: async (r: PhytoSet) => putSets([r]),
    bulkPut: async (rows: PhytoSet[]) => putSets(rows),
    bulkAdd: async (rows: PhytoSet[]) => putSets(rows),
    get: async (id: string) => useLibrary.getState().sets[id],
    toArray: async () => Object.values(useLibrary.getState().sets),
  },
  gatherings: {
    put: async (r: Gathering) => putGatherings([r]),
    bulkPut: async (rows: Gathering[]) => putGatherings(rows),
    get: async (id: string) => useLibrary.getState().gatherings[id],
    toArray: async () => Object.values(useLibrary.getState().gatherings),
  },
};

export async function resetDb() {
  useAuthStore.setState({ session: null, isLoading: false });
  useLibrary.setState({
    sets: {},
    order: [],
    gatherings: {},
    gatheringOrder: [],
    libraryLoaded: true,
    activeWorkspace: "personal",
  });
  useGatheringSections.setState({ hidden: {}, arranged: {}, loaded: {} });
}
