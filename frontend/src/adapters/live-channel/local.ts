import { reconnectDelay } from "@/lib/remote-protocol";
import type { ChannelAccess, ListenHandlers, Listener } from "./types";

export function listenLocal(
  access: Extract<ChannelAccess, { kind: "local" }>,
  h: ListenHandlers,
): Listener {
  let ws: WebSocket | null = null;
  let stopped = false;
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ping: ReturnType<typeof setInterval> | null = null;
  const open = () => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${window.location.host}${access.path}?topic=${encodeURIComponent(access.topic)}`;
    const sock = new WebSocket(url);
    ws = sock;
    sock.onopen = () => {
      attempts = 0;
      h.onStatus?.(true);
      ping = setInterval(() => sock.readyState === WebSocket.OPEN && sock.send("ping"), 25_000);
    };
    sock.onmessage = (e) => {
      try {
        h.onMessage(JSON.parse(e.data));
      } catch {}
    };
    sock.onclose = () => {
      if (ping) clearInterval(ping);
      ping = null;
      if (ws === sock) ws = null;
      h.onStatus?.(false);
      if (stopped) return;
      timer = setTimeout(open, reconnectDelay(attempts++));
    };
  };
  open();
  const onVisible = () => {
    if (document.visibilityState !== "visible" || ws || stopped) return;
    if (timer) clearTimeout(timer);
    open();
  };
  document.addEventListener("visibilitychange", onVisible);
  return {
    close() {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearTimeout(timer);
      if (ping) clearInterval(ping);
      ws?.close(1000);
    },
  };
}
