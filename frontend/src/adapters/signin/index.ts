import { clientConfig } from "@/api/client";
import { createLocalSignIn } from "./local";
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
