import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@/test/fake-api";

vi.mock("@/adapters/signin", () => ({
  getSignIn: async () => ({ token: async () => "t" }),
}));

import { gatheringSectionsReady, loadGatheringSections, useGatheringSections } from "@/lib/store";
import { useAuthStore } from "@/lib/authStore";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SONG = "song-1";

const set = (id: string, entry: Record<string, unknown>) => ({
  id,
  version: 1,
  workspace_id: "w",
  title: "",
  live: null,
  link: null,
  created_at: "",
  updated_at: "",
  deleted_at: null,
  entries: [{ id: `${id}-e`, item_id: SONG, position: 0, ...entry }],
});

beforeEach(() => {
  sessionStorage.clear();
  useGatheringSections.setState({ hidden: {}, arranged: {}, loaded: {} });
  useAuthStore.setState({
    session: { access_token: "t", user: { id: "u", email: "a@b.c", name: "" } },
    isLoading: false,
  });
  const api = installFakeApi();
  api.items.set(SONG, { id: SONG, version: 1 });
  api.sets.set(
    A,
    set(A, {
      arrangement: ["Verse 1#0", "Chorus#0", "Chorus#0"],
      hidden_sections: ["Bridge#0"],
    }),
  );
  api.sets.set(B, set(B, { arrangement: null, hidden_sections: null }));
});

describe("per-gathering section state", () => {
  it("keeps the same song's hides and arrangement apart in each gathering", async () => {
    await loadGatheringSections(A);
    await loadGatheringSections(B);
    const s = useGatheringSections.getState();
    expect(s.arranged[A][SONG]).toEqual(["Verse 1#0", "Chorus#0", "Chorus#0"]);
    expect(s.hidden[A][SONG]).toEqual(["Bridge#0"]);
    // B must not inherit A's setup for the song.
    expect(s.arranged[B][SONG]).toBeUndefined();
    expect(s.hidden[B][SONG]).toBeUndefined();
  });

  it("an edit in one gathering leaves the other alone", async () => {
    await loadGatheringSections(A);
    await loadGatheringSections(B);
    useGatheringSections.getState().setArrangement(B, SONG, ["Chorus#0"]);
    useGatheringSections.getState().setHidden(B, SONG, ["Verse 1#0"]);
    const s = useGatheringSections.getState();
    expect(s.arranged[A][SONG]).toEqual(["Verse 1#0", "Chorus#0", "Chorus#0"]);
    expect(s.hidden[A][SONG]).toEqual(["Bridge#0"]);
    expect(s.arranged[B][SONG]).toEqual(["Chorus#0"]);
  });

  it("isn't ready until the gathering's own state is in", async () => {
    expect(gatheringSectionsReady(useGatheringSections.getState(), A)).toBe(false);
    await loadGatheringSections(A);
    expect(gatheringSectionsReady(useGatheringSections.getState(), A)).toBe(true);
    expect(gatheringSectionsReady(useGatheringSections.getState(), B)).toBe(false);
  });

  it("is ready at once from the tab's own copy, and signed out", async () => {
    useGatheringSections.getState().setHidden(B, SONG, ["Verse 1#0"]);
    expect(gatheringSectionsReady(useGatheringSections.getState(), B)).toBe(true);
    useAuthStore.setState({ session: null, isLoading: false });
    await loadGatheringSections(A);
    expect(gatheringSectionsReady(useGatheringSections.getState(), A)).toBe(true);
  });
});
