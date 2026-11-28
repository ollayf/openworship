export type ChannelAccess =
  | { kind: "local"; path: string; topic: string }
  | { kind: "supabase"; url: string; anonKey: string; topic: string; token: string };

export type ChannelMessage = { event: string; payload: Record<string, unknown> };

export interface Listener {
  close(): void;
}

export type ListenHandlers = {
  onMessage: (m: ChannelMessage) => void;
  onStatus?: (connected: boolean) => void;
};
