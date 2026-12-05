import { afterEach, describe, expect, it } from "vitest";
import { hadSession } from "@/adapters/signin";
import { VIEWER_STORAGE_KEY } from "@/adapters/live-channel/supabase";

const token = (exp: number) =>
  `h.${btoa(JSON.stringify({ sub: "u1", email: "ada@example.test", iat: 1, exp }))}.s`;

afterEach(() => localStorage.clear());

describe("hadSession", () => {
  it("is false for a visitor", () => {
    expect(hadSession()).toBe(false);
  });

  it("is true for a Local test sign-in that has not run out", () => {
    localStorage.setItem("ow-local-session", token(Date.now() / 1000 + 3600));
    expect(hadSession()).toBe(true);
  });

  it("is false for a Local test sign-in that has run out", () => {
    localStorage.setItem("ow-local-session", token(Date.now() / 1000 - 60));
    expect(hadSession()).toBe(false);
  });

  it("is true for the provider's stored session, which can be refreshed", () => {
    localStorage.setItem(
      "sb-abcd-auth-token",
      JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 1 }),
    );
    expect(hadSession()).toBe(true);
  });

  it("is false for anything else the provider or a Screen keeps", () => {
    localStorage.setItem("sb-abcd-auth-token-code-verifier", JSON.stringify("v"));
    localStorage.setItem(VIEWER_STORAGE_KEY, JSON.stringify({ refresh_token: "r" }));
    localStorage.setItem("sb-abcd-auth-token", "not json");
    expect(hadSession()).toBe(false);
  });
});
