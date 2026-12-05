import { afterEach, expect, it, vi } from "vitest";
import { clientConfig } from "@/api/client";
import { useServerConfig } from "@/lib/server-config";

afterEach(() => vi.unstubAllGlobals());

it("keeps the server's config where a screen can read it at once, after it has loaded", async () => {
  const answer = {
    signin: "local",
    liveChannel: "local",
    supabaseUrl: "",
    supabasePublishableKey: "",
    providers: [],
    youversion: false,
  };
  let reachable = false;
  const fetched = vi.fn(async () => {
    if (!reachable) throw new TypeError("offline");
    return new Response(JSON.stringify(answer), { status: 200 });
  });
  vi.stubGlobal("fetch", fetched);
  expect(useServerConfig.getState().config).toBeNull();

  await expect(clientConfig()).rejects.toThrow(/offline/i);
  expect(useServerConfig.getState().config).toBeNull();

  reachable = true;
  await expect(clientConfig()).resolves.toEqual(answer);
  expect(useServerConfig.getState().config).toEqual(answer);

  await clientConfig();
  expect(fetched).toHaveBeenCalledTimes(2);
});
