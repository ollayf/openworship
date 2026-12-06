import { describe, expect, it, vi } from "vitest";

const signOutSpy = vi.hoisted(() => vi.fn());
vi.mock("@/adapters/signin", () => ({
  getSignIn: async () => ({ signOut: signOutSpy, current: async () => null }),
}));

import { forgetDeletedAccount } from "@/lib/account";
import { wasUserSignOut } from "@/lib/session-lost";

describe("forgetDeletedAccount", () => {
  it("signs out, clears this device and keeps the sign-out marked as chosen", async () => {
    signOutSpy.mockResolvedValueOnce(undefined);
    localStorage.setItem("background-v1", "white");
    await forgetDeletedAccount();
    expect(signOutSpy).toHaveBeenCalled();
    expect(localStorage.getItem("background-v1")).toBeNull();
    expect(wasUserSignOut(localStorage, Date.now())).toBe(true);
  });
});
