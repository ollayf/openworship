import { create } from "zustand";
import type { ClientConfig } from "@/api/types";

export type Readable = ReadonlySet<number> | null;

export const useServerConfig = create<{ config: ClientConfig | null; readable?: Readable }>(() => ({
  config: null,
}));

let readableLoad: Promise<Readable> | null = null;

export function loadReadable(): Promise<Readable> {
  readableLoad ??= import("@/api/client")
    .then(async ({ clientConfig, get }) => {
      const config = useServerConfig.getState().config ?? (await clientConfig());
      if (!config.youversion) return null;
      const found = await get<{ youversion: number[] | null }>("/scripture/versions", {
        auth: false,
      });
      return found.youversion?.length ? new Set(found.youversion) : null;
    })
    .catch(() => null)
    .then((readable) => {
      if (readable === null) readableLoad = null;
      useServerConfig.setState({ readable });
      return readable;
    });
  return readableLoad;
}

export function forgetReadable() {
  readableLoad = null;
  useServerConfig.setState({ readable: undefined });
}
