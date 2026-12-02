import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi, type FakeApi } from "@/test/fake-api";
import { DEFAULT_BACKGROUND } from "@/lib/background";
import { DEFAULT_SONG_TEMPLATE } from "@/lib/slide-settings";

const session = {
  access_token: "t",
  user: { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "ada@example.test", name: "Ada" },
};

let api: FakeApi;

async function boot(fresh = true) {
  vi.resetModules();
  if (fresh) api = installFakeApi({ group: true });
  localStorage.setItem(
    "ow-local-session",
    `x.${btoa(JSON.stringify({ sub: session.user.id, email: session.user.email, iat: 1, exp: 4e9 }))}.y`,
  );
  const { useAuthStore } = await import("@/lib/authStore");
  useAuthStore.setState({ session });
  const store = await import("@/lib/store");
  const before = store.useLibrary.getState();
  await store.useLibrary.getState().loadFromDb();
  return { ...store, before };
}

const look = (s: {
  background: { bg: string; aspect?: string };
  fadeMs: number;
  songTemplate: { fontFamily?: string };
}) => ({
  bg: s.background.bg,
  aspect: s.background.aspect ?? "16:9",
  fadeMs: s.fadeMs,
  font: s.songTemplate.fontFamily,
});

const plain = {
  bg: DEFAULT_BACKGROUND.bg,
  aspect: "16:9",
  fadeMs: 0,
  font: DEFAULT_SONG_TEMPLATE.fontFamily,
};
const churchLook = { bg: "white", aspect: "4:3", fadeMs: 200, font: "mono" };

async function dressTheGroup(useLibrary: Awaited<ReturnType<typeof boot>>["useLibrary"]) {
  await useLibrary.getState().setActiveWorkspace(api.groupId);
  useLibrary.getState().setBackground({ bg: "white", aspect: "4:3" });
  useLibrary.getState().setFadeMs(200);
  useLibrary.getState().setSongTemplate({ fontFamily: "mono" });
  await useLibrary.getState().setActiveWorkspace("personal");
  await vi.waitFor(() => expect(api.groupSettings.fadeMs).toBe(200));
}

describe("display settings belong to the Workspace", () => {
  beforeEach(() => localStorage.clear());

  it("shows each Workspace's own settings straight after a switch", async () => {
    const { useLibrary } = await boot();
    await dressTheGroup(useLibrary);
    expect(look(useLibrary.getState())).toEqual(plain);
    await useLibrary.getState().setActiveWorkspace(api.groupId);
    expect(look(useLibrary.getState())).toEqual(churchLook);
    await useLibrary.getState().setActiveWorkspace("personal");
    expect(look(useLibrary.getState())).toEqual(plain);
  });

  it("starts a Group that saved nothing from the defaults, not from Personal", async () => {
    api = installFakeApi({ group: true });
    Object.assign(api.settings, {
      songTemplate: { fontFamily: "serif", textCase: "upper", position: "top" },
    });
    const { useLibrary } = await boot(false);
    expect(useLibrary.getState().songTemplate.fontFamily).toBe("serif");
    await useLibrary.getState().setActiveWorkspace(api.groupId);
    expect(useLibrary.getState().songTemplate).toEqual(DEFAULT_SONG_TEMPLATE);
  });

  it("keeps each Workspace's settings after a reload", async () => {
    const first = await boot();
    await dressTheGroup(first.useLibrary);
    const { useLibrary, before } = await boot(false);
    expect(look(before)).toEqual(plain);
    expect(look(useLibrary.getState())).toEqual(plain);
    await useLibrary.getState().setActiveWorkspace(api.groupId);
    const reloaded = await boot(false);
    expect(look(reloaded.before)).toEqual(churchLook);
    expect(look(reloaded.useLibrary.getState())).toEqual(churchLook);
  });
});
