import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@/lib/agent-access", async (real) => ({
  ...(await real<typeof import("@/lib/agent-access")>()),
  listAgentKeys: async () => [
    {
      id: "k1",
      name: "",
      hint: "owk_AbCd…WxYz",
      workspace_id: "w1",
      workspace_kind: "personal",
      workspace_name: "Personal",
      last_used_at: null,
      created_at: "2026-12-03T00:00:00Z",
    },
  ],
}));

import { AgentAccessDialog } from "@/components/AgentAccessDialog";

describe("Agent access key hint", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows the key's own letters, its ellipsis drawn as one plain character", async () => {
    await act(async () => root.render(<AgentAccessDialog open onOpenChange={() => {}} />));
    await act(async () => {});
    const shown = [
      ...document.querySelectorAll<HTMLElement>("[data-testid=agent-keys] span"),
    ].filter(
      (el) =>
        el.textContent === "owk_AbCd…WxYz" &&
        [...el.querySelectorAll(".font-sans")].some((e) => e.textContent === "…"),
    );
    expect(shown.length).toBe(2);
    for (const el of shown) {
      let at: HTMLElement | null = el;
      let upper = false;
      while (at) {
        if (at.classList.contains("normal-case")) break;
        if (at.classList.contains("uppercase")) upper = true;
        at = at.parentElement;
      }
      expect(upper).toBe(false);
    }
  });
});
