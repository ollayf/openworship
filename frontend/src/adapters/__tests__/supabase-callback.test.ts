import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseSignIn } from "@/adapters/signin/supabase";

const SUPABASE = "https://ref.supabase.test";
const KEY = "sb_publishable_test";

const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "");
const now = Math.floor(Date.now() / 1000);
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  aud: "authenticated",
  role: "authenticated",
  email: "ada@example.test",
  app_metadata: { provider: "google" },
  user_metadata: { full_name: "Ada" },
  created_at: "2026-12-01T00:00:00Z",
};
const accessToken = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
  sub: user.id,
  aud: "authenticated",
  role: "authenticated",
  exp: now + 3600,
  iat: now,
})}.sig`;

async function googleSendsBackTo(next: string): Promise<string> {
  const before = createClient(SUPABASE, KEY, { auth: { flowType: "pkce" } });
  const { data } = await before.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      skipBrowserRedirect: true,
    },
  });
  const back = new URL(new URL(data.url!).searchParams.get("redirect_to")!);
  back.searchParams.set("code", "google-code");
  return back.pathname + back.search;
}

let exchanges = 0;

beforeEach(() => {
  localStorage.clear();
  exchanges = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/token?grant_type=pkce")) {
        exchanges += 1;
        if (exchanges > 1) {
          return new Response(JSON.stringify({ code: 400, error_code: "flow_state_not_found" }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            access_token: accessToken,
            token_type: "bearer",
            expires_in: 3600,
            expires_at: now + 3600,
            refresh_token: "refresh-1",
            user,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(user), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.pushState({}, "", "/");
});

describe("coming back from Google to the callback", () => {
  it("signs the person in once and keeps the return address", async () => {
    const callback = await googleSendsBackTo("/live/abc123");
    window.history.pushState({}, "", callback);
    expect(new URLSearchParams(window.location.search).get("next")).toBe("/live/abc123");

    const signIn = createSupabaseSignIn(SUPABASE, KEY);
    const session = await signIn.completeRedirect!();

    expect(session?.user.id).toBe(user.id);
    expect(exchanges).toBe(1);
  });
});
