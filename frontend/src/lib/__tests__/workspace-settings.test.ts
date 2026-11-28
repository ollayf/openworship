import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@/test/fake-api";

vi.mock("@/adapters/signin", () => ({
  getSignIn: async () => ({ token: async () => "t" }),
}));

import {
  DEFAULT_WORKSPACE_SETTINGS,
  fetchWorkspaceSettings,
  saveWorkspaceSettings,
  workspaceSettingsFromJson,
} from "@/lib/workspace-settings";
import { clearMe } from "@/lib/workspaces";

beforeEach(() => {
  localStorage.clear();
  clearMe();
});

describe("workspaceSettingsFromJson", () => {
  it("reads the defaults from nothing", () => {
    expect(workspaceSettingsFromJson({})).toEqual(DEFAULT_WORKSPACE_SETTINGS);
    expect(workspaceSettingsFromJson(null)).toEqual(DEFAULT_WORKSPACE_SETTINGS);
  });

  it("never reads the same language twice", () => {
    const s = workspaceSettingsFromJson({ multiLanguage: true, language: "zh", language2: "zh" });
    expect(s.language2).not.toBe(s.language);
  });

  it("falls back to English for an unknown language code", () => {
    expect(workspaceSettingsFromJson({ language: "xx-unknown" }).language).toBe("en");
  });
});

describe("fetch and save through the API", () => {
  it("reads the workspace's settings and writes a patch", async () => {
    const api = installFakeApi();
    expect(await fetchWorkspaceSettings({ groupId: null })).toEqual({
      settings: DEFAULT_WORKSPACE_SETTINGS,
      exists: true,
    });
    expect(await saveWorkspaceSettings({ groupId: null }, { language: "ja" })).toBe(true);
    expect(api.settings).toEqual({ language: "ja" });
    const patch = api.calls.find((c) => c.method === "PATCH");
    expect(patch?.path).toBe(`/workspaces/${api.personalId}/settings`);
  });

  it("reports false when the write is refused", async () => {
    const api = installFakeApi();
    await fetchWorkspaceSettings({ groupId: null });
    api.failNext(403, "Only an Admin can change the group's settings");
    expect(await saveWorkspaceSettings({ groupId: null }, { language: "ko" })).toBe(false);
  });
});
