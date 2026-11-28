import { create } from "zustand";

export type Notice = { id: number; text: string; tone: "info" | "error" };

let next = 1;

export const useNotices = create<{ notices: Notice[] }>(() => ({ notices: [] }));

export function notify(text: string, tone: Notice["tone"] = "info", ms = 6000) {
  const id = next++;
  useNotices.setState((s) => ({
    notices: [...s.notices.filter((n) => n.text !== text), { id, text, tone }],
  }));
  setTimeout(() => dismiss(id), ms);
}

export function dismiss(id: number) {
  useNotices.setState((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
}
