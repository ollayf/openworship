import { createClient, type Session as SbSession } from "@supabase/supabase-js";
import type { Session, SignInAdapter, SignInEvent } from "./types";

function toSession(s: SbSession | null): Session | null {
  if (!s) return null;
  const meta = (s.user.user_metadata ?? {}) as Record<string, unknown>;
  return {
    access_token: s.access_token,
    user: {
      id: s.user.id,
      email: s.user.email ?? "",
      name: String(meta.full_name ?? meta.name ?? ""),
      created_at: s.user.created_at,
      last_sign_in_at: s.user.last_sign_in_at,
      user_metadata: meta,
    },
  };
}

export function createSupabaseSignIn(url: string, publishableKey: string): SignInAdapter {
  const client = createClient(url, publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, flowType: "pkce" },
  });
  return {
    kind: "supabase",
    async current() {
      return toSession((await client.auth.getSession()).data.session);
    },
    async token() {
      return (await client.auth.getSession()).data.session?.access_token ?? null;
    },
    onChange(cb) {
      const { data } = client.auth.onAuthStateChange((event, s) => {
        const mapped: SignInEvent | null =
          event === "SIGNED_IN" || event === "INITIAL_SESSION"
            ? s
              ? "SIGNED_IN"
              : null
            : event === "SIGNED_OUT"
              ? "SIGNED_OUT"
              : event === "TOKEN_REFRESHED"
                ? "TOKEN_REFRESHED"
                : null;
        if (mapped) cb(mapped, toSession(s));
      });
      return () => data.subscription.unsubscribe();
    },
    async signInWithProvider(provider, next) {
      const redirectTo = `${window.location.origin}/auth/callback${
        next ? `?next=${encodeURIComponent(next)}` : ""
      }`;
      const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo } });
      if (error) throw error;
    },
    async completeRedirect() {
      const params = new URLSearchParams(window.location.search);
      const tokenHash = params.get("token_hash");
      const type = params.get("type");
      if (tokenHash && (type === "magiclink" || type === "email")) {
        const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
        if (error) throw error;
        return toSession(data.session);
      }
      const code = params.get("code");
      if (code) {
        const made = (await client.auth.getSession()).data.session;
        if (made) return toSession(made);
        const { data, error } = await client.auth.exchangeCodeForSession(code);
        if (error) throw error;
        return toSession(data.session);
      }
      return toSession((await client.auth.getSession()).data.session);
    },
    async renew() {
      const { data, error } = await client.auth.refreshSession();
      return !error && !!data.session;
    },
    async signOut() {
      await client.auth.signOut({ scope: "local" });
    },
  };
}
