import { createClient } from "@supabase/supabase-js";
import type { ChannelAccess, ListenHandlers, Listener } from "./types";

export function listenSupabase(
  access: Extract<ChannelAccess, { kind: "supabase" }>,
  h: ListenHandlers,
): Listener {
  const client = createClient(access.url, access.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  client.realtime.setAuth(access.token);
  const channel = client
    .channel(access.topic, { config: { private: true } })
    .on("broadcast", { event: "*" }, (m) =>
      h.onMessage({ event: m.event, payload: (m.payload ?? {}) as Record<string, unknown> }),
    )
    .subscribe((status) => h.onStatus?.(status === "SUBSCRIBED"));
  return {
    close() {
      void client.removeChannel(channel);
    },
  };
}
