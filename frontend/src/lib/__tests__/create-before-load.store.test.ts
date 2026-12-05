import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi, type FakeApi } from "@/test/fake-api";

const session = {
  access_token: "t",
  user: { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "ada@example.test", name: "Ada" },
};

let api: FakeApi;

async function open(opts: { signedIn?: boolean; group?: boolean } = {}) {
  vi.resetModules();
  api = installFakeApi({ group: opts.group });
  localStorage.setItem(
    "ow-local-session",
    `x.${btoa(JSON.stringify({ sub: session.user.id, email: session.user.email, iat: 1, exp: 4e9 }))}.y`,
  );
  const auth = await import("@/lib/authStore");
  if (opts.signedIn !== false) auth.useAuthStore.getState().setSession(session);
  const store = await import("@/lib/store");
  return { ...store, ...auth };
}

const scripture = (name = "New Scripture") => ({
  name,
  kind: "scripture" as const,
  slides: [],
});

const posts = (path: RegExp) => api.calls.filter((c) => c.method === "POST" && path.test(c.path));

describe("creating before the library has loaded", () => {
  beforeEach(() => localStorage.clear());

  it("keeps and saves an Item created while the person's Workspaces are still loading", async () => {
    const { useLibrary, flushPushes } = await open();
    const release = api.hold("GET", /^\/me$/);
    const loading = useLibrary.getState().loadFromDb();
    const id = useLibrary.getState().createSet(scripture());
    await new Promise((r) => setTimeout(r, 20));
    expect(posts(/\/items$/)).toHaveLength(0);
    release();
    await loading;
    await flushPushes();
    expect(useLibrary.getState().libraryLoaded).toBe(true);
    expect(useLibrary.getState().sets[id]?.name).toBe("New Scripture");
    expect(api.items.get(id)).toMatchObject({
      title: "New Scripture",
      workspace_id: api.personalId,
    });
    expect(posts(/\/items$/)).toHaveLength(1);
  });

  it("saves the Item as it stands when the library arrives, edits included", async () => {
    const { useLibrary, flushPushes } = await open();
    const release = api.hold("GET", /^\/me$/);
    const loading = useLibrary.getState().loadFromDb();
    const id = useLibrary.getState().createSet(scripture());
    useLibrary.getState().updateSet(id, { name: "John 3" });
    await new Promise((r) => setTimeout(r, 450));
    release();
    await loading;
    await flushPushes();
    expect(useLibrary.getState().sets[id]?.name).toBe("John 3");
    expect(api.items.get(id)?.title).toBe("John 3");
    expect(posts(/\/items$/)).toHaveLength(1);
  });

  it("keeps and saves a Set created in that window, with the Item added to it", async () => {
    const { useLibrary, flushPushes } = await open();
    const release = api.hold("GET", /^\/me$/);
    const loading = useLibrary.getState().loadFromDb();
    const gid = useLibrary.getState().createGathering("Sunday");
    const id = useLibrary.getState().createSet(scripture());
    useLibrary.getState().addSetToGathering(gid, id);
    useLibrary.getState().renameGathering(gid, "Easter");
    release();
    await loading;
    await flushPushes();
    expect(useLibrary.getState().gatherings[gid]).toMatchObject({ name: "Easter", setIds: [id] });
    expect(api.sets.get(gid)).toMatchObject({ title: "Easter", workspace_id: api.personalId });
    expect((api.sets.get(gid)!.entries as { item_id: string }[]).map((e) => e.item_id)).toEqual([
      id,
    ]);
  });

  it("saves what was created before the sign-in check finished", async () => {
    const { useLibrary, useAuthStore, flushPushes } = await open({ signedIn: false });
    expect(useAuthStore.getState().isLoading).toBe(true);
    const id = useLibrary.getState().createSet(scripture());
    const gid = useLibrary.getState().createGathering("Sunday");
    useAuthStore.getState().setSession(session);
    await useLibrary.getState().loadFromDb();
    await flushPushes();
    expect(useLibrary.getState().sets[id]).toBeDefined();
    expect(api.items.has(id)).toBe(true);
    expect(useLibrary.getState().gatherings[gid]).toBeDefined();
    expect(api.sets.has(gid)).toBe(true);
  });

  it("does not save what was made during a sign-in check that ended signed out", async () => {
    const { useLibrary, useAuthStore, flushPushes } = await open({ signedIn: false });
    expect(useAuthStore.getState().isLoading).toBe(true);
    const during = useLibrary.getState().createSet(scripture("During"));
    const duringSet = useLibrary.getState().createGathering("During");
    useAuthStore.getState().setSession(null);
    await new Promise((r) => setTimeout(r, 20));
    const after = useLibrary.getState().createSet(scripture("After"));
    useAuthStore.getState().setSession(session);
    await useLibrary.getState().loadFromDb();
    await flushPushes();
    expect(api.items.has(after)).toBe(false);
    expect(api.items.has(during)).toBe(false);
    expect(api.sets.has(duringSet)).toBe(false);
    expect(posts(/\/(items|sets)$/)).toHaveLength(0);
  });

  it("saves into the Group that is open when the page loads", async () => {
    localStorage.clear();
    vi.resetModules();
    api = installFakeApi({ group: true });
    localStorage.setItem("active-workspace-v1", api.groupId);
    const { useAuthStore } = await import("@/lib/authStore");
    useAuthStore.getState().setSession(session);
    const { useLibrary, flushPushes } = await import("@/lib/store");
    const release = api.hold("GET", /^\/me$/);
    const loading = useLibrary.getState().loadFromDb();
    const id = useLibrary.getState().createSet(scripture());
    release();
    await loading;
    await flushPushes();
    expect(api.items.get(id)?.workspace_id).toBe(api.groupId);
    expect(useLibrary.getState().sets[id]?.group_id).toBe(api.groupId);
  });

  it("saves into the Personal workspace when the Group that was open is gone", async () => {
    localStorage.clear();
    vi.resetModules();
    api = installFakeApi();
    localStorage.setItem("active-workspace-v1", api.groupId);
    const { useAuthStore } = await import("@/lib/authStore");
    useAuthStore.getState().setSession(session);
    const { useLibrary, flushPushes } = await import("@/lib/store");
    const release = api.hold("GET", /^\/me$/);
    const loading = useLibrary.getState().loadFromDb();
    const id = useLibrary.getState().createSet(scripture());
    const gid = useLibrary.getState().createGathering("Sunday");
    release();
    await loading;
    await flushPushes();
    expect(useLibrary.getState().activeWorkspace).toBe("personal");
    expect(useLibrary.getState().sets[id]).toBeDefined();
    expect(api.items.get(id)?.workspace_id).toBe(api.personalId);
    expect(useLibrary.getState().gatherings[gid]).toBeDefined();
    expect(api.sets.get(gid)?.workspace_id).toBe(api.personalId);
  });

  it("keeps an Item and a Set saved while the library list was on its way", async () => {
    const { useLibrary, flushPushes } = await open();
    const release = api.holdAfterRead(/^\/workspaces\/[^/]+\/(items|sets)$/);
    const loading = useLibrary.getState().loadFromDb();
    await vi.waitFor(() =>
      expect(api.calls.filter((c) => /\/(items|sets)$/.test(c.path))).toHaveLength(2),
    );
    const id = useLibrary.getState().createSet(scripture());
    const gid = useLibrary.getState().createGathering("Sunday");
    await flushPushes();
    expect(api.items.has(id)).toBe(true);
    expect(api.sets.has(gid)).toBe(true);
    release();
    await loading;
    expect(useLibrary.getState().sets[id]).toBeDefined();
    expect(useLibrary.getState().order).toContain(id);
    expect(useLibrary.getState().gatherings[gid]).toBeDefined();
    useLibrary.getState().updateSet(id, { name: "Psalm 23" });
    useLibrary.getState().renameGathering(gid, "Easter");
    await flushPushes();
    expect(api.items.get(id)?.title).toBe("Psalm 23");
    expect(api.sets.get(gid)?.title).toBe("Easter");
  });

  it("keeps a change saved while a refresh that read the older copy was on its way", async () => {
    const { useLibrary, useRemoteRevisions, flushPushes } = await open();
    await useLibrary.getState().loadFromDb();
    const { useNotices } = await import("@/lib/notice");
    const id = useLibrary.getState().createSet(scripture());
    const gid = useLibrary.getState().createGathering("Sunday");
    await flushPushes();
    const release = api.holdAfterRead(/^\/workspaces\/[^/]+\/(items|sets)$/);
    const before = api.calls.length;
    const refreshing = useLibrary.getState().refreshLibrary();
    await vi.waitFor(() =>
      expect(api.calls.slice(before).filter((c) => /\/(items|sets)$/.test(c.path))).toHaveLength(2),
    );
    useLibrary.getState().updateSet(id, { name: "Psalm 23" });
    useLibrary.getState().renameGathering(gid, "Easter");
    await flushPushes();
    release();
    await refreshing;
    expect(useLibrary.getState().sets[id].name).toBe("Psalm 23");
    expect(useLibrary.getState().gatherings[gid].name).toBe("Easter");
    expect(useRemoteRevisions.getState().rev[id]).toBeUndefined();
    useLibrary.getState().updateSet(id, { name: "Psalm 24" });
    useLibrary.getState().renameGathering(gid, "Pentecost");
    await flushPushes();
    expect(api.items.get(id)?.title).toBe("Psalm 24");
    expect(api.sets.get(gid)?.title).toBe("Pentecost");
    expect(useNotices.getState().notices).toHaveLength(0);
  });
});

describe("deleting while a refresh is on its way", () => {
  beforeEach(() => localStorage.clear());

  const refreshHeld = async (useLibrary: Awaited<ReturnType<typeof open>>["useLibrary"]) => {
    const release = api.holdAfterRead(/^\/workspaces\/[^/]+\/(items|sets)$/);
    const before = api.calls.length;
    const refreshing = useLibrary.getState().refreshLibrary();
    await vi.waitFor(() =>
      expect(api.calls.slice(before).filter((c) => /\/(items|sets)$/.test(c.path))).toHaveLength(2),
    );
    return { release, refreshing };
  };

  it("keeps an Item and a Set deleted when the refresh read them before the delete", async () => {
    const { useLibrary, flushPushes } = await open();
    await useLibrary.getState().loadFromDb();
    const id = useLibrary.getState().createSet(scripture());
    const gid = useLibrary.getState().createGathering("Sunday");
    await flushPushes();
    const { release, refreshing } = await refreshHeld(useLibrary);
    await useLibrary.getState().deleteSets([id]);
    useLibrary.getState().deleteGathering(gid);
    await vi.waitFor(() => expect(api.sets.has(gid)).toBe(false));
    expect(api.items.has(id)).toBe(false);
    release();
    await refreshing;
    expect(useLibrary.getState().sets[id]).toBeUndefined();
    expect(useLibrary.getState().order).not.toContain(id);
    expect(useLibrary.getState().gatherings[gid]).toBeUndefined();
    expect(useLibrary.getState().gatheringOrder).not.toContain(gid);
  });

  it("keeps an Item and a Set deleted while their delete is still on its way", async () => {
    const { useLibrary, flushPushes } = await open();
    await useLibrary.getState().loadFromDb();
    const id = useLibrary.getState().createSet(scripture());
    const gid = useLibrary.getState().createGathering("Sunday");
    await flushPushes();
    const { release, refreshing } = await refreshHeld(useLibrary);
    const holdDelete = api.hold("DELETE", /^\/(items|sets)\//);
    const deleting = useLibrary.getState().deleteSets([id]);
    useLibrary.getState().deleteGathering(gid);
    await vi.waitFor(() => expect(api.calls.filter((c) => c.method === "DELETE")).toHaveLength(2));
    release();
    await refreshing;
    expect(useLibrary.getState().sets[id]).toBeUndefined();
    expect(useLibrary.getState().gatherings[gid]).toBeUndefined();
    holdDelete();
    await deleting;
    await useLibrary.getState().loadFromDb();
    expect(useLibrary.getState().sets[id]).toBeUndefined();
    expect(useLibrary.getState().gatherings[gid]).toBeUndefined();
  });

  it("brings an Item back when its delete fails", async () => {
    const { useLibrary, flushPushes } = await open();
    await useLibrary.getState().loadFromDb();
    const id = useLibrary.getState().createSet(scripture());
    await flushPushes();
    api.failNext(400, "No");
    await useLibrary.getState().deleteSets([id]);
    expect(api.items.has(id)).toBe(true);
    expect(useLibrary.getState().sets[id]).toBeDefined();
  });
});

describe("changing display settings before the library has loaded", () => {
  beforeEach(() => localStorage.clear());

  it("saves a change made before the sign-in check finished and keeps showing it", async () => {
    const { useLibrary, useAuthStore } = await open({ signedIn: false });
    Object.assign(api.settings, { fadeMs: 100 });
    useLibrary.getState().setFadeMs(300);
    await new Promise((r) => setTimeout(r, 600));
    expect(api.calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    useAuthStore.getState().setSession(session);
    await useLibrary.getState().loadFromDb();
    expect(useLibrary.getState().fadeMs).toBe(300);
    await vi.waitFor(() => expect(api.settings.fadeMs).toBe(300));
    expect(useLibrary.getState().fadeMs).toBe(300);
  });

  it("saves a change made while the person's Workspaces are loading and keeps showing it", async () => {
    const { useLibrary } = await open();
    Object.assign(api.settings, { fadeMs: 100, background: { bg: "white" } });
    const release = api.hold("GET", /^\/me$/);
    const loading = useLibrary.getState().loadFromDb();
    useLibrary.getState().setFadeMs(300);
    await new Promise((r) => setTimeout(r, 600));
    release();
    await loading;
    expect(useLibrary.getState().fadeMs).toBe(300);
    await vi.waitFor(() => expect(api.settings.fadeMs).toBe(300));
    await vi.waitFor(() => expect(useLibrary.getState().background.bg).toBe("white"));
    expect(useLibrary.getState().fadeMs).toBe(300);
  });

  it("sends nothing for a person who turns out to be signed out", async () => {
    const { useLibrary, useAuthStore } = await open({ signedIn: false });
    useLibrary.getState().setFadeMs(300);
    await new Promise((r) => setTimeout(r, 600));
    useAuthStore.getState().setSession(null);
    await new Promise((r) => setTimeout(r, 20));
    expect(api.calls).toHaveLength(0);
    expect(useLibrary.getState().fadeMs).toBe(300);
  });
});
