import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi, type FakeApi } from "@/test/fake-api";

const DELETED = { message: "This account was deleted.", code: "account_deleted" };

let api: FakeApi;

async function boot() {
  vi.resetModules();
  api = installFakeApi();
  localStorage.setItem(
    "ow-local-session",
    `x.${btoa(JSON.stringify({ sub: "ada", email: "ada@example.test", iat: 1, exp: 4e9 }))}.y`,
  );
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

  it("leaves a request made without a sign-in alone", async () => {
    const { get, setUnauthorizedHandler } = await boot();
    const handler = vi.fn(async () => true);
    setUnauthorizedHandler(handler);
    api.failNext(401, DELETED);
    await get("/me", { auth: false }).catch(() => null);
    expect(handler).not.toHaveBeenCalled();
  });
});
