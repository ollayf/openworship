import { describe, expect, it, vi } from "vitest";

const signOutSpy = vi.hoisted(() => vi.fn());
vi.mock("@/adapters/signin", () => ({
  getSignIn: async () => ({ signOut: signOutSpy, current: async () => null }),
}));

import { signOut } from "@/lib/auth";
import { wasUserSignOut } from "@/lib/session-lost";

describe("signOut", () => {
  it("signs out through the sign-in adapter and marks it as chosen", async () => {
    signOutSpy.mockResolvedValueOnce(undefined);
    await signOut();
    expect(signOutSpy).toHaveBeenCalled();
    expect(wasUserSignOut(window.localStorage, Date.now())).toBe(true);
  });

  it("resolves { error: null } even when the adapter fails", async () => {
    signOutSpy.mockRejectedValueOnce(new Error("network down"));
    await expect(signOut()).resolves.toEqual({ error: null });
  });
});
