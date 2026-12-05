import type { Session, SignInAdapter, SignInEvent } from "./types";

const KEY = "ow-local-session";

function decode(token: string): Session | null {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) return null;
    return {
      access_token: token,
      user: {
        id: payload.sub,
        email: payload.email,
        name: payload.name ?? "",
        created_at: new Date(payload.iat * 1000).toISOString(),
        user_metadata: { full_name: payload.name ?? "" },
      },
    };
  } catch {
    return null;
  }
}

export function storedLocalSession(): boolean {
  try {
    const t = localStorage.getItem(KEY);
    return !!t && decode(t) !== null;
  } catch {
    return false;
  }
}

export function createLocalSignIn(): SignInAdapter {
  const listeners = new Set<(e: SignInEvent, s: Session | null) => void>();
  const read = () => {
    try {
      const t = localStorage.getItem(KEY);
      return t ? decode(t) : null;
    } catch {
      return null;
    }
  };
  const emit = (e: SignInEvent, s: Session | null) => listeners.forEach((l) => l(e, s));
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    const s = e.newValue ? decode(e.newValue) : null;
    emit(s ? "SIGNED_IN" : "SIGNED_OUT", s);
  });
  return {
    kind: "local",
    current: async () => read(),
    token: async () => read()?.access_token ?? null,
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async signInWithProvider(_provider, next) {
      window.location.href = `/login${next ? `?next=${encodeURIComponent(next)}` : ""}`;
    },
    async signInAsTestPerson(email, name) {
      const res = await fetch("/api/dev/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, name: name ?? "" }),
      });
      if (!res.ok) throw new Error("Local sign-in failed");
      const { token } = (await res.json()) as { token: string };
      localStorage.setItem(KEY, token);
      const s = decode(token)!;
      emit("SIGNED_IN", s);
      return s;
    },
    async renew() {
      return read() !== null;
    },
    async signOut() {
      localStorage.removeItem(KEY);
      emit("SIGNED_OUT", null);
    },
  };
}
