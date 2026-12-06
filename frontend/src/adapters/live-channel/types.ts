export type ChannelAccess =
  | { kind: "local"; path: string; topic: string }
  | {
      kind: "supabase";
      url: string;
      publishableKey: string;
      topic: string;
      grant: string;
      checkIn?: string;
    };

export type ChannelMessage = { event: string; payload: Record<string, unknown> };

export interface Listener {
  close(): void;
}

export type ListenHandlers = {
  onMessage: (m: ChannelMessage) => void;
  onStatus?: (connected: boolean) => void;
};

export type ListenOptions = {
  checkIn?: boolean;
};
