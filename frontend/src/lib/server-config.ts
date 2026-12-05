import { create } from "zustand";
import type { ClientConfig } from "@/api/types";

export const useServerConfig = create<{ config: ClientConfig | null }>(() => ({ config: null }));
