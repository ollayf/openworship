import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi, type FakeApi } from "@/test/fake-api";
import type { SongResult } from "../songs";

const session = {
  access_token: "t",
  user: { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "ada@example.test", name: "Ada" },
};

let api: FakeApi;

async function boot() {
  vi.resetModules();
  api = installFakeApi();
  localStorage.setItem(
    "ow-local-session",
    `x.${btoa(JSON.stringify({ sub: session.user.id, email: session.user.email, iat: 1, exp: 4e9 }))}.y`,
  );
  const { useAuthStore } = await import("@/lib/authStore");
  useAuthStore.setState({ session });
  const store = await import("@/lib/store");
  await store.useLibrary.getState().loadFromDb();
  const lookup = await import("@/lib/song-lookup");
  return { ...store, ...lookup };
}

const reasons: SongResult = {
  title: "10,000 Reasons",
  artist: "Matt Redman",
  key: "G",
  source: "local",
  lyrics: ["Bless the (C)Lord, O my (G)soul,", "(D/F#)O my (Em)soul,", "", "The sun comes up"].join(
    "\n",
  ),
};

const plain: SongResult = {
  title: "Way Maker",
  artist: "Sinach",
  source: "online",
  lyrics: "You are here, moving in our midst\nI worship You, I worship You",
};

describe("song lookup when adding to a Set", () => {
  beforeEach(() => localStorage.clear());

  it("looks up only from three letters", async () => {
    const { shouldLookUp } = await boot();
    expect(shouldLookUp("")).toBe(false);
    expect(shouldLookUp(" am ")).toBe(false);
    expect(shouldLookUp("ama")).toBe(true);
  });

  it("hides a lookup result named like one of your Items", async () => {
    const { lookupsNotInCatalogue } = await boot();
    const shown = lookupsNotInCatalogue([reasons, plain], ["10,000 reasons!", "Other"]);
    expect(shown.map((r) => r.title)).toEqual(["Way Maker"]);
  });

  it("makes the song as the editor's lookup does, chords and key included", async () => {
    const { songFromLookup } = await boot();
    const made = songFromLookup(reasons, 2);
    expect(made.name).toBe("10,000 Reasons");
    expect(made.kind).toBe("song");
    expect(made.slides.map((s) => s.lines)).toEqual([
      ["Bless the (C)Lord, O my (G)soul,", "(D/F#)O my (Em)soul,"],
      ["The sun comes up"],
    ]);
    expect(made.chords).toEqual({ key: "G", display: "letters", hidden: true });
    expect(songFromLookup(plain, 2).chords).toBeUndefined();
  });

  it("adds the looked-up song to the end of the Set and to the catalogue", async () => {
    const { useLibrary, flushPushes, addSongToSet } = await boot();
    const gid = useLibrary.getState().createGathering("Sunday");
    const first = useLibrary.getState().createSet({ name: "A", kind: "song", slides: [] });
    useLibrary.getState().addSetToGathering(gid, first);
    const id = addSongToSet(gid, reasons);
    const named = addSongToSet(gid, "Brand new");
    await flushPushes();
    expect(useLibrary.getState().gatherings[gid].setIds).toEqual([first, id, named]);
    expect(useLibrary.getState().order).toContain(id);
    expect(api.items.get(id)?.title).toBe("10,000 Reasons");
    const content = api.items.get(id)?.content as { chords?: unknown; slides: unknown[] };
    expect(content.chords).toEqual({ key: "G", display: "letters", hidden: true });
    expect(content.slides).toHaveLength(2);
    expect(api.items.get(named)?.title).toBe("Brand new");
    const row = api.sets.get(gid)!;
    expect((row.entries as { item_id: string }[]).map((e) => e.item_id)).toEqual([
      first,
      id,
      named,
    ]);
  });
});
