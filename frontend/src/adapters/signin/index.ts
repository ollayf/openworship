import { clientConfig } from "@/api/client";
import { createLocalSignIn, storedLocalSession } from "./local";
import type { SignInAdapter } from "./types";

export type { Provider, Session, SessionUser, SignInAdapter, SignInEvent } from "./types";

let adapter: Promise<SignInAdapter> | null = null;

export function getSignIn(): Promise<SignInAdapter> {
  adapter ??= clientConfig()
    .then(async (cfg) => {
      if (cfg.signin === "supabase") {
        const { createSupabaseSignIn } = await import("./supabase");
        return createSupabaseSignIn(cfg.supabaseUrl, cfg.supabasePublishableKey);
      }
      return createLocalSignIn();
    })
    .catch((e) => {
      adapter = null;
      throw e;
    });
  return adapter;
}

const SUPABASE_SESSION = /^sb-.+-auth-token$/;

export function hadSession(): boolean {
  if (storedLocalSession()) return true;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !SUPABASE_SESSION.test(key)) continue;
      const stored = JSON.parse(localStorage.getItem(key) ?? "null") as {
        refresh_token?: unknown;
      } | null;
      if (typeof stored?.refresh_token === "string" && stored.refresh_token) return true;
    }
  } catch {
    return false;
  }
  return false;
}
