export interface SessionUser {
  id: string;
  email: string;
  name: string;
  created_at?: string;
  last_sign_in_at?: string;
  user_metadata?: Record<string, unknown>;
}

export interface Session {
  access_token: string;
  user: SessionUser;
}

export type Provider = "google" | "discord" | "github";

export type SignInEvent = "SIGNED_IN" | "SIGNED_OUT" | "TOKEN_REFRESHED";

export interface SignInAdapter {
  kind: "local" | "supabase";
  current(): Promise<Session | null>;
  token(): Promise<string | null>;
  onChange(cb: (event: SignInEvent, session: Session | null) => void): () => void;
  signInWithProvider(provider: Provider, next?: string): Promise<void>;
  signInAsTestPerson?(email: string, name?: string): Promise<Session>;
  completeRedirect?(): Promise<Session | null>;
  renew(): Promise<boolean>;
  signOut(): Promise<void>;
}
