import { create } from "zustand";
import type { Session } from "@/adapters/signin/types";

export type { Session } from "@/adapters/signin/types";

interface AuthStore {
  session: Session | null;
  isLoading: boolean;
  setSession: (session: Session | null) => void;
}

export const useAuthStore = create<AuthStore>((set) => ({
  session: null,
  isLoading: true,
  setSession: (session) => set({ session, isLoading: false }),
}));

export function useIsSignedIn() {
  return useAuthStore((s) => s.session !== null);
}

export function useUserEmail() {
  return useAuthStore((s) => s.session?.user?.email ?? null);
}
