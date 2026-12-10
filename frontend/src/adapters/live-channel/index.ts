import { listenLocal } from "./local";
import type { ChannelAccess, ListenHandlers, ListenOptions, Listener } from "./types";

export type { ChannelAccess, ChannelMessage, Listener, ListenOptions } from "./types";

export const READ_WHILE_DOWN_MS = 5000;

export function readWhileDown(read: () => void) {
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  return {
    connected(up: boolean) {
      if (up) stop();
      else timer ??= setInterval(read, READ_WHILE_DOWN_MS);
    },
    stop,
  };
}

export function listen(
  access: ChannelAccess,
  h: ListenHandlers,
  options: ListenOptions = {},
): Listener {
  if (access.kind === "local") return listenLocal(access, h);
  let inner: Listener | null = null;
  let closed = false;
  void import("./supabase").then(({ listenSupabase }) => {
    if (!closed) inner = listenSupabase(access, h, options);
  });
  return {
    close() {
      closed = true;
      inner?.close();
    },
  };
}
