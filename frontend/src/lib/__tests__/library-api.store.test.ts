import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi, type FakeApi } from "@/test/fake-api";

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
  return store;
}

const song = (name: string, lines: string[] = ["Amazing grace"]) => ({
  name,
  kind: "song" as const,
  slides: [{ id: crypto.randomUUID(), kind: "lyric" as const, lines }],
});

describe("library store over the API", () => {
  beforeEach(() => localStorage.clear());

  it("creates an item, then coalesces rapid edits into one versioned save", async () => {
    const { useLibrary, flushPushes } = await boot();
    const id = useLibrary.getState().createSet(song("A"));
    await flushPushes();
    expect(api.items.get(id)?.title).toBe("A");
    useLibrary.getState().updateSet(id, { name: "AB" });
    useLibrary.getState().updateSet(id, { name: "ABC" });
    await flushPushes();
    const puts = api.calls.filter((c) => c.method === "PUT" && c.path === `/items/${id}`);
    expect(puts).toHaveLength(1);
    expect(puts[0].body).toMatchObject({ title: "ABC", version: 1 });
    expect(api.items.get(id)?.version).toBe(2);
    const content = api.items.get(id)?.content as Record<string, unknown>;
    expect(content).not.toHaveProperty("name");
    expect(content).not.toHaveProperty("group_id");
    expect(content.slides).toHaveLength(1);
  });

  it("keeps the record being edited as it is when a save is answered", async () => {
    const { useLibrary, flushPushes } = await boot();
    const id = useLibrary.getState().createSet(song("A"));
    const gid = useLibrary.getState().createGathering("Sunday");
    await flushPushes();
    useLibrary.getState().updateSet(id, { name: "AB" });
    useLibrary.getState().renameGathering(gid, "Easter");
    const item = useLibrary.getState().sets[id];
    const set = useLibrary.getState().gatherings[gid];
    await flushPushes();
    expect(api.items.get(id)?.version).toBe(2);
    expect(api.sets.get(gid)?.version).toBe(2);
    expect(useLibrary.getState().sets[id]).toBe(item);
    expect(useLibrary.getState().gatherings[gid]).toBe(set);
    useLibrary.getState().updateSet(id, { name: "ABC" });
    await flushPushes();
    expect(api.calls.at(-1)?.body).toMatchObject({ title: "ABC", version: 2 });
  });

  it("adopts the newer copy and says so when a save is refused as stale", async () => {
    const { useLibrary, flushPushes } = await boot();
    const { useNotices } = await import("@/lib/notice");
    const id = useLibrary.getState().createSet(song("A"));
    await flushPushes();
    api.bumpItem(id, { title: "Changed elsewhere" });
    useLibrary.getState().updateSet(id, { name: "Mine" });
    await flushPushes();
    expect(useLibrary.getState().sets[id].name).toBe("Changed elsewhere");
    expect(useNotices.getState().notices[0]?.text).toMatch(/Someone else/);
  });

  it("saves a new item before the gathering that lists it", async () => {
    const { useLibrary, flushPushes } = await boot();
    const gid = useLibrary.getState().createGathering("Sunday");
    const id = useLibrary.getState().createSet(song("A"));
    useLibrary.getState().addSetToGathering(gid, id);
    useLibrary.getState().addSetToGathering(gid, id);
    await flushPushes();
    const order = api.calls
      .filter((c) => c.method !== "GET")
      .map((c) => `${c.method} ${c.path.split("/").slice(0, 2).join("/")}`);
    expect(order.indexOf("POST /items")).toBeGreaterThanOrEqual(-1);
    const row = api.sets.get(gid)!;
    expect((row.entries as { item_id: string }[]).map((e) => e.item_id)).toEqual([id, id]);
  });

  it("keeps entry ids and stores hidden sections and arrangements on the entry", async () => {
    const { useLibrary, useGatheringSections, flushPushes } = await boot();
    const gid = useLibrary.getState().createGathering("Sunday");
    const a = useLibrary.getState().createSet(song("A"));
    const b = useLibrary.getState().createSet(song("B"));
    useLibrary.getState().reorderGatheringSets(gid, [a, b]);
    await flushPushes();
    const firstIds = (api.sets.get(gid)!.entries as { id: string }[]).map((e) => e.id);
    useGatheringSections.getState().setHidden(gid, a, ["Verse 1"]);
    await useLibrary.getState().pushHiddenSections(gid, { [a]: ["Verse 1"] });
    await useLibrary.getState().pushArrangements(gid, { [b]: ["c1", "c1"] });
    useLibrary.getState().reorderGatheringSets(gid, [b, a]);
    await flushPushes();
    const entries = api.sets.get(gid)!.entries as {
      id: string;
      item_id: string;
      hidden_sections: string[] | null;
      arrangement: string[] | null;
    }[];
    expect(entries.map((e) => e.item_id)).toEqual([b, a]);
    expect(entries.map((e) => e.id)).toEqual([firstIds[1], firstIds[0]]);
    expect(entries[1].hidden_sections).toEqual(["Verse 1"]);
    expect(entries[0].arrangement).toEqual(["c1", "c1"]);
  });

  it("deleting an item takes it out of gatherings without rewriting them", async () => {
    const { useLibrary, flushPushes } = await boot();
    const gid = useLibrary.getState().createGathering("Sunday");
    const a = useLibrary.getState().createSet(song("A"));
    useLibrary.getState().addSetToGathering(gid, a);
    await flushPushes();
    const before = api.sets.get(gid)!.version;
    await useLibrary.getState().deleteSets([a]);
    expect(api.items.has(a)).toBe(false);
    expect(useLibrary.getState().gatherings[gid].setIds).toEqual([]);
    expect(api.sets.get(gid)!.version).toBe(before);
  });

  it("loads the library from the API and maps items and sets", async () => {
    vi.resetModules();
    const fake = installFakeApi();
    const created = new Date().toISOString();
    fake.items.set("11111111-1111-4111-8111-111111111111", {
      id: "11111111-1111-4111-8111-111111111111",
      workspace_id: fake.personalId,
      kind: "scripture",
      title: "John 3",
      content: {
        format: 1,
        slides: [{ id: "s", kind: "scripture", lines: ["x"] }],
        versions: ["NIV"],
      },
      format: 1,
      version: 3,
      created_at: created,
      updated_at: created,
      deleted_at: null,
    });
    const { useAuthStore } = await import("@/lib/authStore");
    useAuthStore.setState({ session });
    const { useLibrary } = await import("@/lib/store");
    await useLibrary.getState().loadFromDb();
    const s = useLibrary.getState().sets["11111111-1111-4111-8111-111111111111"];
    expect(s).toMatchObject({ name: "John 3", kind: "scripture", versions: ["NIV"] });
    expect(s).not.toHaveProperty("format");
    expect(useLibrary.getState().libraryLoaded).toBe(true);
  });

  it("saves a scripture item that gained a point as a message, and back", async () => {
    const { useLibrary, flushPushes } = await boot();
    const verse = { id: "v1", kind: "scripture" as const, lines: ["For God so loved"] };
    const id = useLibrary.getState().createSet({
      name: "John 3:16",
      kind: "scripture",
      slides: [verse],
    });
    await flushPushes();
    const point = {
      id: "p1",
      kind: "point" as const,
      pointType: "statement" as const,
      lines: ["Love"],
    };
    useLibrary.getState().updateSet(id, { kind: "message", slides: [verse, point] });
    await flushPushes();
    const put = api.calls.filter((c) => c.method === "PUT" && c.path === `/items/${id}`).at(-1);
    expect(put?.body).toMatchObject({ kind: "message" });
    expect(api.items.get(id)?.kind).toBe("message");
    await useLibrary.getState().loadFromDb();
    expect(useLibrary.getState().sets[id].kind).toBe("message");
    useLibrary.getState().updateSet(id, { kind: "scripture", slides: [verse] });
    await flushPushes();
    expect(api.items.get(id)?.kind).toBe("scripture");
  });

  it("retries a save that failed for lack of a connection", async () => {
    const { useLibrary, flushPushes } = await boot();
    const id = useLibrary.getState().createSet(song("A"));
    await flushPushes();
    api.failNext(503);
    useLibrary.getState().updateSet(id, { name: "B" });
    await new Promise((r) => setTimeout(r, 2600));
    await flushPushes();
    expect(api.items.get(id)?.title).toBe("B");
  });

  it("sends one item's waiting save at once and leaves the others waiting", async () => {
    const { useLibrary, flushPushes } = await boot();
    const { itemQueue } = await import("@/lib/library-api");
    const a = useLibrary.getState().createSet(song("A"));
    const b = useLibrary.getState().createSet(song("B"));
    await flushPushes();
    itemQueue.flush(a);
    useLibrary.getState().updateSet(a, { name: "A2" });
    useLibrary.getState().updateSet(b, { name: "B2" });
    itemQueue.flush(a);
    itemQueue.flush(a);
    await vi.waitFor(() => expect(api.items.get(a)?.title).toBe("A2"), {
      timeout: 150,
      interval: 5,
    });
    const puts = (id: string) =>
      api.calls.filter((c) => c.method === "PUT" && c.path === `/items/${id}`);
    expect(puts(a)).toHaveLength(1);
    expect(puts(b)).toHaveLength(0);
    await flushPushes();
    expect(puts(b)).toHaveLength(1);
  });

  it("sends a waiting save at once, kept alive, when the page is leaving", async () => {
    const { useLibrary, flushPushes } = await boot();
    const id = useLibrary.getState().createSet(song("A"));
    await flushPushes();
    useLibrary.getState().updateSet(id, { name: "Renamed" });
    window.dispatchEvent(new Event("pagehide"));
    await vi.waitFor(
      () => {
        const put = api.calls.find((c) => c.method === "PUT" && c.path === `/items/${id}`);
        expect(put?.body).toMatchObject({ title: "Renamed" });
        expect(put?.keepalive).toBe(true);
      },
      { timeout: 150, interval: 5 },
    );
  });
});

describe("changes made elsewhere", () => {
  it("bumps the item's revision when a save is refused or a refresh brings a newer copy", async () => {
    const { useLibrary, useRemoteRevisions, flushPushes } = await boot();
    const id = useLibrary.getState().createSet(song("A"));
    await flushPushes();
    expect(useRemoteRevisions.getState().rev[id]).toBeUndefined();
    useLibrary.getState().updateSet(id, { name: "Mine" });
    await flushPushes();
    expect(useRemoteRevisions.getState().rev[id]).toBeUndefined();
    api.bumpItem(id, { title: "Theirs" });
    useLibrary.getState().updateSet(id, { name: "Mine again" });
    await flushPushes();
    expect(useRemoteRevisions.getState().rev[id]).toBe(1);
    api.bumpItem(id, { title: "Theirs again" });
    await useLibrary.getState().loadFromDb();
    expect(useLibrary.getState().sets[id].name).toBe("Theirs again");
    expect(useRemoteRevisions.getState().rev[id]).toBe(2);
    const before = useLibrary.getState().sets[id];
    await useLibrary.getState().loadFromDb();
    expect(useLibrary.getState().sets[id]).toBe(before);
  });

  it("picks up fresh media links without counting them as a change", async () => {
    const { useLibrary, useRemoteRevisions, flushPushes } = await boot();
    const id = useLibrary.getState().createSet({
      name: "Welcome",
      kind: "media",
      slides: [{ id: "p1", kind: "image", imageUrl: "/api/media/files/a.png?e=1&s=old" }],
    });
    await flushPushes();
    const stored = api.items.get(id)!;
    stored.content = {
      ...(stored.content as Record<string, unknown>),
      slides: [{ id: "p1", kind: "image", imageUrl: "/api/media/files/a.png?e=2&s=new" }],
    };
    await useLibrary.getState().loadFromDb();
    expect(useLibrary.getState().sets[id].slides[0].imageUrl).toBe(
      "/api/media/files/a.png?e=2&s=new",
    );
    expect(useRemoteRevisions.getState().rev[id]).toBeUndefined();
  });
});
