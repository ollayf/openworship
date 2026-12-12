import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: Record<string, unknown[]> = {};
let authHandler: ((event: string, s: unknown) => void) | null = null;
let broadcast: ((m: { event: string; payload: unknown }) => void) | null = null;
let stored: unknown = null;

const sbSession = {
  access_token: "tok",
  user: {
    id: "u1",
    email: "ada@example.com",
    created_at: "2026-01-01",
    last_sign_in_at: "2026-01-02",
    user_metadata: { full_name: "Ada L" },
  },
};

vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, key: string, opts: unknown) => {
    calls.createClient = [url, key, opts];
    return {
      auth: {
        getSession: async () => ({ data: { session: stored } }),
        onAuthStateChange: (fn: (e: string, s: unknown) => void) => {
          authHandler = fn;
          return { data: { subscription: { unsubscribe: () => {} } } };
        },
        signInWithOAuth: async (args: unknown) => {
          calls.signInWithOAuth = [args];
          return { error: null };
        },
        verifyOtp: async (args: unknown) => {
          calls.verifyOtp = [args];
          return { data: { session: sbSession }, error: null };
        },
        exchangeCodeForSession: async (code: string) => {
          calls.exchange = [code];
          return { data: { session: sbSession }, error: null };
        },
        refreshSession: async () => ({ data: { session: sbSession }, error: null }),
        signInAnonymously: async () => {
          calls.signInAnonymously = [true];
          // check-commit: fake-secret
          return { data: { session: { access_token: "viewer-tok" } }, error: null };
        },
        signOut: async (args: unknown) => {
          calls.signOut = [args];
          return {};
        },
      },
      realtime: { setAuth: (t: string) => (calls.setAuth = [t]) },
      channel: (topic: string, opts: unknown) => {
        calls.channel = [topic, opts];
        const ch = {
          on: (_kind: string, _filter: unknown, fn: typeof broadcast) => {
            broadcast = fn;
            return ch;
          },
          subscribe: (fn: (s: string) => void) => {
            fn("SUBSCRIBED");
            return ch;
          },
        };
        return ch;
      },
      removeChannel: async () => {
        calls.removeChannel = [true];
      },
    };
  },
}));

import { createSupabaseSignIn } from "@/adapters/signin/supabase";
import { listenSupabase } from "@/adapters/live-channel/supabase";

beforeEach(() => {
  for (const k of Object.keys(calls)) delete calls[k];
  stored = sbSession;
});

describe("Supabase sign-in adapter", () => {
  it("maps the Supabase session to the app's session", async () => {
    const a = createSupabaseSignIn("https://x.supabase.co", "anon");
    expect(await a.current()).toEqual({
      access_token: "tok",
      user: {
        id: "u1",
        email: "ada@example.com",
        name: "Ada L",
        created_at: "2026-01-01",
        last_sign_in_at: "2026-01-02",
        user_metadata: { full_name: "Ada L" },
      },
    });
    expect(await a.token()).toBe("tok");
  });

  it("signs in with a provider and returns to the callback with next", async () => {
    const a = createSupabaseSignIn("https://x.supabase.co", "anon");
    await a.signInWithProvider("github", "/present");
    expect(calls.signInWithOAuth[0]).toEqual({
      provider: "github",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=%2Fpresent` },
    });
  });

  it("finishes the redirect by exchanging the code", async () => {
    window.history.pushState({}, "", "/auth/callback?code=abc");
    stored = null;
    const a = createSupabaseSignIn("https://x.supabase.co", "anon");
    expect((await a.completeRedirect!())?.user.id).toBe("u1");
    expect(calls.exchange).toEqual(["abc"]);
  });

  it("does not exchange a code the library has already exchanged", async () => {
    window.history.pushState({}, "", "/auth/callback?code=abc");
    const a = createSupabaseSignIn("https://x.supabase.co", "anon");
    expect((await a.completeRedirect!())?.user.id).toBe("u1");
    expect(calls.exchange).toBeUndefined();
  });

  it("finishes a one-time login link by verifying its token", async () => {
    window.history.pushState({}, "", "/auth/callback?token_hash=th1&type=magiclink");
    const a = createSupabaseSignIn("https://x.supabase.co", "anon");
    expect((await a.completeRedirect!())?.user.id).toBe("u1");
    expect(calls.verifyOtp).toEqual([{ token_hash: "th1", type: "magiclink" }]);
    expect(calls.exchange).toBeUndefined();
  });

  it("ignores a token of a kind it does not handle", async () => {
    window.history.pushState({}, "", "/auth/callback?token_hash=th1&type=recovery");
    const a = createSupabaseSignIn("https://x.supabase.co", "anon");
    await a.completeRedirect!();
    expect(calls.verifyOtp).toBeUndefined();
  });

  it("reports sign-in and sign-out events and signs out on this device only", async () => {
    const a = createSupabaseSignIn("https://x.supabase.co", "anon");
    const seen: string[] = [];
    a.onChange((e) => seen.push(e));
    authHandler!("SIGNED_IN", sbSession);
    authHandler!("TOKEN_REFRESHED", sbSession);
    authHandler!("SIGNED_OUT", null);
    authHandler!("USER_UPDATED", sbSession);
    expect(seen).toEqual(["SIGNED_IN", "TOKEN_REFRESHED", "SIGNED_OUT"]);
    await a.signOut();
    expect(calls.signOut).toEqual([{ scope: "local" }]);
  });
});

describe("Supabase live channel", () => {
  it("signs in as an anonymous viewer, asks for a grant, then listens on a private channel", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const got: unknown[] = [];
    const statuses: boolean[] = [];
    const l = listenSupabase(
      {
        kind: "supabase",
        url: "https://x.supabase.co",
        publishableKey: "sb_publishable_x",
        topic: "screen-abc",
        grant: "/api/live/listen",
      },
      { onMessage: (m) => got.push(m), onStatus: (s) => statuses.push(s) },
    );
    await vi.waitFor(() => expect(calls.channel).toBeDefined());
    expect(calls.createClient?.[1]).toBe("sb_publishable_x");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/live/listen",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ topic: "screen-abc" }),
        headers: expect.objectContaining({ Authorization: "Bearer tok" }),
      }),
    );
    expect(calls.setAuth).toEqual(["tok"]);
    expect(calls.channel).toEqual(["screen-abc", { config: { private: true } }]);
    broadcast!({ event: "state", payload: { seq: 4 } });
    expect(got).toEqual([{ event: "state", payload: { seq: 4 } }]);
    expect(statuses).toEqual([true]);
    l.close();
    expect(calls.removeChannel).toEqual([true]);
    vi.unstubAllGlobals();
  });

  it("reports offline and does not listen when the grant is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    const statuses: boolean[] = [];
    const l = listenSupabase(
      {
        kind: "supabase",
        url: "https://x.supabase.co",
        publishableKey: "sb_publishable_x",
        topic: "screen-gone",
        grant: "/api/live/listen",
      },
      { onMessage: () => {}, onStatus: (s) => statuses.push(s) },
    );
    await vi.waitFor(() => expect(statuses).toEqual([false]));
    expect(calls.channel).toBeUndefined();
    l.close();
    vi.unstubAllGlobals();
  });

  describe("Screen check-ins", () => {
    const access = {
      kind: "supabase" as const,
      url: "https://x.supabase.co",
      publishableKey: "sb_publishable_x",
      topic: "screen-abc",
      grant: "/api/live/listen",
      checkIn: "/api/live/check-in",
    };
    const answering = (checkInStatus: number) =>
      vi.fn(
        async (url: string, _init?: RequestInit) =>
          new Response(null, { status: url === access.checkIn ? checkInStatus : 204 }),
      );
    const checkIns = (f: ReturnType<typeof answering>) =>
      f.mock.calls.filter(([url]) => url === access.checkIn).length;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    });

    it("checks in once subscribed, then every 15 seconds, until the page closes", async () => {
      const fetchMock = answering(204);
      vi.stubGlobal("fetch", fetchMock);
      const l = listenSupabase(access, { onMessage: () => {} }, { checkIn: true });
      await vi.waitFor(() => expect(checkIns(fetchMock)).toBe(1));
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/live/check-in",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ topic: "screen-abc" }),
          headers: expect.objectContaining({ Authorization: "Bearer tok" }),
        }),
      );
      await vi.advanceTimersByTimeAsync(14_000);
      expect(checkIns(fetchMock)).toBe(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(checkIns(fetchMock)).toBe(2);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(checkIns(fetchMock)).toBe(3);
      l.close();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(checkIns(fetchMock)).toBe(3);
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("stops checking in once the Live session has ended", async () => {
      const fetchMock = answering(404);
      vi.stubGlobal("fetch", fetchMock);
      const l = listenSupabase(access, { onMessage: () => {} }, { checkIn: true });
      await vi.waitFor(() => expect(checkIns(fetchMock)).toBe(1));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(checkIns(fetchMock)).toBe(1);
      l.close();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("asks for a new grant when a check-in is refused for want of one", async () => {
      const fetchMock = answering(403);
      vi.stubGlobal("fetch", fetchMock);
      const grants = () => fetchMock.mock.calls.filter(([url]) => url === access.grant).length;
      const l = listenSupabase(access, { onMessage: () => {} }, { checkIn: true });
      await vi.waitFor(() => expect(grants()).toBe(2));
      l.close();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("never checks in for a Follower", async () => {
      const fetchMock = answering(204);
      vi.stubGlobal("fetch", fetchMock);
      const l = listenSupabase({ ...access, topic: "follow-abc" }, { onMessage: () => {} });
      await vi.waitFor(() => expect(calls.channel).toBeDefined());
      await vi.advanceTimersByTimeAsync(60_000);
      expect(checkIns(fetchMock)).toBe(0);
      l.close();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
  });
});
