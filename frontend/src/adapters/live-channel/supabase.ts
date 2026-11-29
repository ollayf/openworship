import { createClient } from "@supabase/supabase-js";
import type { ChannelAccess, ListenHandlers, Listener } from "./types";

export const VIEWER_STORAGE_KEY = "ow-viewer-auth";
const REGRANT_MS = 4 * 60 * 60 * 1000;
const RETRY_MS = 15_000;

export function listenSupabase(
  access: Extract<ChannelAccess, { kind: "supabase" }>,
  h: ListenHandlers,
): Listener {
  const client = createClient(access.url, access.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: VIEWER_STORAGE_KEY },
  });
  let closed = false;
  let channel: ReturnType<typeof client.channel> | null = null;
  let regrant: ReturnType<typeof setInterval> | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;

  const viewerToken = async (): Promise<string> => {
    const current = (await client.auth.getSession()).data.session;
    if (current) return current.access_token;
    const { data, error } = await client.auth.signInAnonymously();
    if (error || !data.session) throw error ?? new Error("No viewer session");
    return data.session.access_token;
  };

  const askForGrant = async (): Promise<string> => {
    const token = await viewerToken();
    const res = await fetch(access.grant, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ topic: access.topic }),
    });
    if (!res.ok) throw new Error(`Listen grant refused (${res.status})`);
    return token;
  };

  const start = async () => {
    try {
      const token = await askForGrant();
      if (closed) return;
      await client.realtime.setAuth(token);
      channel = client
        .channel(access.topic, { config: { private: true } })
        .on("broadcast", { event: "*" }, (m) =>
          h.onMessage({ event: m.event, payload: (m.payload ?? {}) as Record<string, unknown> }),
        )
        .subscribe((status) => h.onStatus?.(status === "SUBSCRIBED"));
      regrant = setInterval(() => void askForGrant().catch(() => {}), REGRANT_MS);
    } catch {
      h.onStatus?.(false);
      if (!closed) retry = setTimeout(() => void start(), RETRY_MS);
    }
  };
  void start();

  return {
    close() {
      closed = true;
      if (regrant) clearInterval(regrant);
      if (retry) clearTimeout(retry);
      if (channel) void client.removeChannel(channel);
    },
  };
}
