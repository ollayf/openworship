import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi, type FakeApi } from "@/test/fake-api";

const DELETED = { message: "This account was deleted.", code: "account_deleted" };

let api: FakeApi;

async function boot(signedIn = true) {
  vi.resetModules();
  api = installFakeApi();
  if (signedIn) {
    localStorage.setItem(
      "ow-local-session",
      `x.${btoa(JSON.stringify({ sub: "ada", email: "ada@example.test", iat: 1, exp: 4e9 }))}.y`,
    );
    const { getSignIn } = await import("@/adapters/signin");
    const { useAuthStore } = await import("@/lib/authStore");
    useAuthStore.getState().setSession(await (await getSignIn()).current());
  }
  const client = await import("@/api/client");
  await client.clientConfig();
  api.calls.length = 0;
  return client;
}

const meCalls = () => api.calls.filter((c) => c.path === "/me").length;

const refusal = (request: Promise<unknown>) =>
  request.then(
    () => {
      throw new Error("the request was not refused");
    },
    (e) => e as { status: number; message: string },
  );

describe("a refused request", () => {
  beforeEach(() => localStorage.clear());

  it("says the account was deleted, once, and is not sent again", async () => {
    const { get, setUnauthorizedHandler, ApiError } = await boot();
    const handler = vi.fn(async () => true);
    setUnauthorizedHandler(handler);
    api.failNext(401, DELETED);
    const err = await refusal(get("/me"));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
    expect(err.message).toBe("This account was deleted.");
    expect(handler.mock.calls).toEqual([[true]]);
    expect(meCalls()).toBe(1);
  });

  it("is sent once more when the sign-in could be renewed", async () => {
    const { get, setUnauthorizedHandler } = await boot();
    const handler = vi.fn(async () => true);
    setUnauthorizedHandler(handler);
    api.failNext(401, "Your sign-in has expired. Sign in again.");
    const me = await get<{ user: { email: string } }>("/me");
    expect(me.user.email).toBe("ada@example.test");
    expect(handler.mock.calls).toEqual([[false]]);
    expect(meCalls()).toBe(2);
  });

  it("is not sent again when the sign-in could not be renewed", async () => {
    const { get, setUnauthorizedHandler } = await boot();
    setUnauthorizedHandler(async () => false);
    api.failNext(401, "Your sign-in has expired. Sign in again.");
    const err = await refusal(get("/me"));
    expect(err.status).toBe(401);
    expect(meCalls()).toBe(1);
  });

  it("reports a deleted account even on the second try", async () => {
    const { get, setUnauthorizedHandler } = await boot();
    const handler = vi.fn(async (deleted: boolean) => {
      if (!deleted) api.failNext(401, DELETED);
      return true;
    });
    setUnauthorizedHandler(handler);
    api.failNext(401, "Your sign-in has expired. Sign in again.");
    const err = await refusal(get("/me"));
    expect(err.message).toBe("This account was deleted.");
    expect(handler.mock.calls).toEqual([[false], [true]]);
    expect(meCalls()).toBe(2);
  });

  it("signs nobody out when a visitor, signed in to nothing, is refused", async () => {
    const { get, setUnauthorizedHandler } = await boot(false);
    const handler = vi.fn(async () => false);
    setUnauthorizedHandler(handler);
    api.failNext(401, "Sign in to use this.");
    const err = await refusal(get("/scripture/bolls/get-text/ESV/43/3/"));
    expect(err.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it("still handles a refusal of a request that carried a sign-in before the app has read who is signed in", async () => {
    const { get, setUnauthorizedHandler } = await boot();
    const { useAuthStore } = await import("@/lib/authStore");
    useAuthStore.getState().setSession(null);
    const handler = vi.fn(async () => false);
    setUnauthorizedHandler(handler);
    api.failNext(401, "Sign in to use this.");
    const err = await refusal(get("/me"));
    expect(err.status).toBe(401);
    expect(handler.mock.calls).toEqual([[false]]);
  });

  it("leaves a request made without a sign-in alone", async () => {
    const { get, setUnauthorizedHandler } = await boot();
    const handler = vi.fn(async () => true);
    setUnauthorizedHandler(handler);
    api.failNext(401, DELETED);
    await get("/me", { auth: false }).catch(() => null);
    expect(handler).not.toHaveBeenCalled();
  });
});
