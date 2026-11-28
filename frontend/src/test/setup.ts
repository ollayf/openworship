import { beforeEach } from "vitest";

if (!globalThis.crypto?.subtle) {
  const { webcrypto } = await import("node:crypto");
  Object.defineProperty(globalThis, "crypto", { value: webcrypto });
}

beforeEach(() => {
  // Tests that run in the node environment (sw.test.ts) have no localStorage.
  if (typeof localStorage !== "undefined") localStorage.clear();
});
