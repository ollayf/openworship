import { describe, expect, it, vi } from "vitest";
import { act, forwardRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

vi.mock("@tanstack/react-router", () => ({
  Link: forwardRef<HTMLAnchorElement, { to?: string; children?: ReactNode }>(
    ({ to, children }, ref) => (
      <a ref={ref} href={to}>
        {children}
      </a>
    ),
  ),
}));

import { AgentAccessEntry } from "@/content/updates-release";

describe("the Updates entry about Agents", () => {
  it("gives the Muse steps", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("ul");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<AgentAccessEntry />));
    expect(host.textContent).toContain(
      "With Muse: make a key under Settings, Agent access, and stay on the Muse tab. Copy the message there, which carries this site’s address and your new key, paste it into a new chat in Muse and send it. Say yes when Muse asks to connect",
    );
    act(() => root.unmount());
    host.remove();
  });
});
