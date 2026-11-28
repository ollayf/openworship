import { listenLocal } from "./local";
import type { ChannelAccess, ListenHandlers, Listener } from "./types";

export type { ChannelAccess, ChannelMessage, Listener } from "./types";

export function listen(access: ChannelAccess, h: ListenHandlers): Listener {
  if (access.kind === "local") return listenLocal(access, h);
  let inner: Listener | null = null;
  let closed = false;
  void import("./supabase").then(({ listenSupabase }) => {
    if (!closed) inner = listenSupabase(access, h);
  });
  return {
    close() {
      closed = true;
      inner?.close();
    },
  };
}
