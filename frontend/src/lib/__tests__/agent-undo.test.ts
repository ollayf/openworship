import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentChangeOut } from "@/api/types";

const api = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), del: vi.fn() }));
const library = vi.hoisted(() => ({ refreshLibrary: vi.fn() }));

vi.mock("@/api/client", async (real) => ({
  ...(await real<typeof import("@/api/client")>()),
  ...api,
}));
vi.mock("@/lib/store", () => ({ useLibrary: { getState: () => library } }));

import { ApiError } from "@/api/client";
import { undoAgentChange } from "@/lib/agent-access";

const undone = { id: "c1", undone_at: "2026-12-05T10:00:00Z" } as AgentChangeOut;

describe("undoing an Agent's change", () => {
  beforeEach(() => {
    api.post.mockReset();
    library.refreshLibrary.mockReset();
  });

  it("answers as soon as the server has, without waiting for the Library to reload", async () => {
    api.post.mockResolvedValue(undone);
    library.refreshLibrary.mockReturnValue(new Promise(() => {}));
    const answer = await Promise.race([
      undoAgentChange("c1"),
      new Promise((resolve) => setTimeout(() => resolve("still waiting"), 50)),
    ]);
    expect(answer).toEqual(undone);
    expect(library.refreshLibrary).toHaveBeenCalledTimes(1);
  });

  it("still passes on the server's refusal and leaves the Library alone", async () => {
    api.post.mockRejectedValue(new ApiError(409, { message: "This item was changed again" }));
    await expect(undoAgentChange("c1")).rejects.toBeInstanceOf(ApiError);
    expect(library.refreshLibrary).not.toHaveBeenCalled();
  });

  it("does not fail when the Library reload fails", async () => {
    api.post.mockResolvedValue(undone);
    library.refreshLibrary.mockRejectedValue(new Error("offline"));
    await expect(undoAgentChange("c1")).resolves.toEqual(undone);
  });
});
