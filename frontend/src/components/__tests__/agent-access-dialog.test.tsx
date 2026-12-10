import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type {
  AgentChangeOut,
  AgentKeyMade,
  GroupAgentKeyOut,
  MeOut,
  WorkspaceOut,
} from "@/api/types";

const calls = vi.hoisted(() => ({
  listAgentKeys: vi.fn(),
  listGroupAgentKeys: vi.fn(),
  listAgentChanges: vi.fn(),
  switchOffAgentKey: vi.fn(),
  undoAgentChange: vi.fn(),
  makeAgentKey: vi.fn(),
}));

vi.mock("@/lib/agent-access", async (real) => ({
  ...(await real<typeof import("@/lib/agent-access")>()),
  ...calls,
}));

const setLink = vi.hoisted(() => ({ switchOffLink: vi.fn() }));
vi.mock("@/hooks/use-set-link", () => setLink);

import { ApiError } from "@/api/client";
import { AgentAccessDialog } from "@/components/AgentAccessDialog";
import { useWorkspaces } from "@/lib/workspaces";

const NOW = "2026-12-05T10:00:00Z";

function workspace(id: string, kind: "personal" | "group", role: WorkspaceOut["role"], name = "") {
  return { id, kind, name, role, plan: "free", settings: {}, created_at: NOW, owner_id: null };
}

function signIn(...workspaces: WorkspaceOut[]) {
  const me: MeOut = {
    user: { id: "u1", email: "ada@example.test", display_name: "Ada" },
    workspaces,
  };
  useWorkspaces.setState({ me, loaded: true });
}

function groupKey(over: Partial<GroupAgentKeyOut>): GroupAgentKeyOut {
  return {
    id: "k-ben",
    workspace_id: "g1",
    workspace_name: "Band",
    workspace_kind: "group",
    name: "Ben's Cursor",
    hint: "owk_BenB…enBe",
    created_at: "2026-12-01T09:00:00Z",
    last_used_at: null,
    person_name: "Ben",
    mine: false,
    ...over,
  };
}

function change(over: Partial<AgentChangeOut> = {}): AgentChangeOut {
  return {
    id: "c1",
    workspace_id: "p1",
    workspace_name: "Personal",
    workspace_kind: "personal",
    target_kind: "item",
    action: "changed",
    target_id: "i1",
    target_state: "present",
    name: "Amazing Grace",
    name_before: over.name ?? "Amazing Grace",
    key_name: "Claude Code",
    person_name: "Ada",
    mine: true,
    created_at: new Date(Date.now() - 5 * 60000).toISOString(),
    undone_at: null,
    set_link_on: false,
    ...over,
  };
}

function part(title: string): HTMLElement {
  const label = [...document.querySelectorAll<HTMLElement>("div")].find(
    (el) => el.children.length === 0 && el.textContent === title,
  );
  if (!label?.parentElement) throw new Error(`no part ${title}`);
  return label.parentElement;
}

function button(text: string, within: ParentNode = document): HTMLButtonElement {
  const found = [...within.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent === text,
  );
  if (!found) throw new Error(`no button ${text}`);
  return found;
}

const press = (b: HTMLButtonElement) => act(async () => b.click());

function setupBox(copyLabel: string): HTMLElement {
  const copy = document.querySelector<HTMLButtonElement>(`button[aria-label='${copyLabel}']`);
  if (!copy?.parentElement) throw new Error(`no ${copyLabel}`);
  return copy.parentElement.querySelector("pre")!;
}

function asking(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[role=alertdialog]");
}

describe("Agent access dialog", () => {
  let host: HTMLDivElement;
  let root: Root;

  const show = async () => {
    await act(async () => root.render(<AgentAccessDialog open onOpenChange={() => {}} />));
    await act(async () => {});
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    for (const call of Object.values(calls)) call.mockReset();
    calls.listAgentKeys.mockResolvedValue([]);
    calls.listGroupAgentKeys.mockResolvedValue([]);
    calls.listAgentChanges.mockResolvedValue([]);
    calls.switchOffAgentKey.mockResolvedValue(undefined);
    signIn(workspace("p1", "personal", "owner", "Personal"));
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    useWorkspaces.setState({ me: null, loaded: false });
  });

  it("shows a Group's Owner the other people's keys and lets them switch one off", async () => {
    signIn(workspace("p1", "personal", "owner"), workspace("g1", "group", "owner", "Band"));
    calls.listGroupAgentKeys.mockResolvedValue([
      groupKey({}),
      groupKey({ id: "k-ada", name: "Ada's own", person_name: "Ada", mine: true }),
    ]);
    await show();
    expect(calls.listGroupAgentKeys).toHaveBeenCalledWith("g1");
    const others = part("Other people's keys in Band");
    expect(others.querySelectorAll("li").length).toBe(1);
    const row = others.querySelector("li")!;
    expect(row.textContent).toContain("Ben's Cursor");
    expect(row.textContent).toContain("Ben · owk_BenB…enBe");
    expect(row.textContent).toContain(
      `Made ${new Date("2026-12-01T09:00:00Z").toLocaleDateString()}`,
    );
    expect(row.textContent).toContain("Never used");
    expect(others.textContent).not.toContain("Ada's own");
    expect(others.textContent).not.toContain("example.test");

    await press(button("Switch off", row));
    expect(calls.switchOffAgentKey).not.toHaveBeenCalled();
    expect(asking()?.textContent).toContain("Ben's key “Ben's Cursor” stops working at once");
    await press(button("Switch off", asking()!));
    expect(calls.switchOffAgentKey).toHaveBeenCalledWith("k-ben");
    expect(asking()).toBeNull();
    expect(part("Other people's keys in Band").textContent).toContain("No one else has a key.");
  });

  it("asks before switching off one's own key, and Cancel keeps it", async () => {
    calls.listAgentKeys.mockResolvedValue([
      {
        id: "k-ada",
        workspace_id: "p1",
        workspace_name: "Personal",
        workspace_kind: "personal",
        name: "Claude Code",
        hint: "owk_AdaA…daAd",
        created_at: NOW,
        last_used_at: null,
      },
    ]);
    await show();
    const row = part("Your keys").querySelector("li")!;

    await press(button("Switch off", row));
    const question = asking()!;
    expect(question.textContent).toContain("Switch off this key?");
    expect(question.textContent).toContain(
      "The key “Claude Code” stops working at once, and the agent using it can no longer change anything.",
    );
    expect(question.textContent).toContain(
      "A switched-off key can't be switched on again: a new key is needed.",
    );
    await press(button("Cancel", question));
    expect(asking()).toBeNull();
    expect(calls.switchOffAgentKey).not.toHaveBeenCalled();
    expect(part("Your keys").textContent).toContain("Claude Code");

    await press(button("Switch off", row));
    await press(button("Switch off", asking()!));
    expect(calls.switchOffAgentKey).toHaveBeenCalledWith("k-ada");
    expect(part("Your keys").textContent).toContain("No keys yet.");
  });

  it("shows other people's keys only for Groups the person owns", async () => {
    signIn(
      workspace("p1", "personal", "owner"),
      workspace("g1", "group", "admin", "Band"),
      workspace("g2", "group", "member", "Choir"),
    );
    await show();
    expect(calls.listGroupAgentKeys).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Other people's keys");
  });

  it("lists recent changes by Agents and undoes one", async () => {
    calls.listAgentChanges.mockResolvedValue([
      change(),
      change({
        id: "c2",
        target_kind: "set",
        name: "Sunday",
        workspace_kind: "group",
        workspace_name: "Band",
        key_name: "Ben's Cursor",
        person_name: "Ben",
        mine: false,
      }),
    ]);
    calls.undoAgentChange.mockImplementation(async (id: string) => change({ id, undone_at: NOW }));
    await show();
    const rows = [...part("Recent changes by Agents").querySelectorAll("li")];
    expect(rows.map((r) => r.querySelector(".truncate")?.textContent)).toEqual([
      "Amazing Grace",
      "Sunday",
    ]);
    expect(rows[0].textContent).toContain(
      "Changed · Item · Personal · Claude Code · 5 minutes ago",
    );
    expect(rows[1].textContent).toContain(
      "Changed · Set · Band · Ben's Cursor · Ben · 5 minutes ago",
    );

    await press(button("Undo", rows[0]));
    expect(calls.undoAgentChange).toHaveBeenCalledWith("c1", false);
    const after = [...part("Recent changes by Agents").querySelectorAll("li")];
    expect(after[0].textContent).toContain("Undone");
    expect(after[0].querySelector("button")).toBeNull();
    expect(button("Undo", after[1])).toBeTruthy();
  });

  it("asks before undoing something changed again, then resends with force", async () => {
    calls.listAgentChanges.mockResolvedValue([change()]);
    calls.undoAgentChange.mockImplementation(async (id: string, force: boolean) => {
      if (!force) throw new ApiError(409, { message: "This item was changed again" });
      return change({ id, undone_at: NOW });
    });
    const question = "This was changed again after the Agent's change. Undo anyway?";
    await show();
    await press(button("Undo"));
    expect(document.body.textContent).toContain(question);
    expect(calls.undoAgentChange).toHaveBeenCalledTimes(1);

    await press(button("Cancel"));
    expect(document.body.textContent).not.toContain(question);
    expect(calls.undoAgentChange).toHaveBeenCalledTimes(1);

    await press(button("Undo"));
    await press(button("Undo anyway"));
    expect(calls.undoAgentChange).toHaveBeenLastCalledWith("c1", true);
    const row = part("Recent changes by Agents").querySelector("li")!;
    expect(row.textContent).toContain("Undone");
    expect(document.body.textContent).not.toContain(question);
  });

  it("says in plain words why a change can't be undone", async () => {
    calls.listAgentChanges.mockResolvedValue([
      change(),
      change({ id: "c2", name: "Deleted one", target_state: "deleted" }),
      change({ id: "c3", name: "Purged one", target_state: "gone" }),
    ]);
    const refusal = "This item is in Recently deleted. Restore it first, then undo the change.";
    calls.undoAgentChange.mockRejectedValue(new ApiError(400, refusal));
    await show();
    const rows = [...part("Recent changes by Agents").querySelectorAll("li")];
    expect(rows[1].textContent).toContain("In Recently deleted");
    expect(rows[2].textContent).toContain("No longer exists");
    expect(rows[1].querySelector("button")).toBeNull();
    expect(rows[2].querySelector("button")).toBeNull();

    await press(button("Undo", rows[0]));
    expect(document.body.textContent).toContain(refusal);
    expect(document.body.textContent).not.toContain("Undo anyway?");
    expect(button("Undo", rows[0])).toBeTruthy();
  });

  it("lists what an Agent made or deleted, and restores a deletion", async () => {
    calls.listAgentChanges.mockResolvedValue([
      change({ id: "d1", action: "deleted", name: "Old song", target_state: "deleted" }),
      change({ id: "m1", action: "made", name: "New song" }),
      change({ id: "d2", action: "deleted", name: "Purged", target_state: "gone" }),
      change({ id: "d3", action: "deleted", name: "Back again" }),
    ]);
    calls.undoAgentChange.mockImplementation(async (id: string) =>
      change({ id, action: "deleted", name: "Old song", undone_at: NOW }),
    );
    await show();
    const rows = [...part("Recent changes by Agents").querySelectorAll("li")];
    expect(rows[0].textContent).toContain("Deleted · Item");
    expect(rows[1].textContent).toContain("Made · Item");
    expect(rows[1].querySelector("button")).toBeNull();
    expect(rows[2].textContent).toContain("No longer exists");
    expect(rows[2].querySelector("button")).toBeNull();
    expect(rows[3].textContent).toContain("Restored");
    expect(rows[3].querySelector("button")).toBeNull();

    await press(button("Restore", rows[0]));
    expect(calls.undoAgentChange).toHaveBeenCalledWith("d1", false);
    const after = [...part("Recent changes by Agents").querySelectorAll("li")];
    expect(after[0].textContent).toContain("Restored");
    expect(after[0].querySelector("button")).toBeNull();
  });

  it("shows one quiet line when no Agent has changed anything", async () => {
    await show();
    const changes = part("Recent changes by Agents");
    expect(changes.textContent).toContain("No changes by Agents in the last 30 days.");
    expect(changes.querySelector("[data-testid=agent-changes]")).toBeNull();
  });

  it("shows the earlier name beside a name the Agent changed", async () => {
    calls.listAgentChanges.mockResolvedValue([
      change({ name: "Renamed by Agent", name_before: "Amazing Grace" }),
      change({ id: "c2", name: "Sunday", name_before: "Sunday" }),
      change({ id: "c3", name: "", name_before: "Old title" }),
    ]);
    await show();
    const names = [...part("Recent changes by Agents").querySelectorAll("li .truncate")].map(
      (el) => el.textContent,
    );
    expect(names).toEqual([
      "Renamed by Agent (was Amazing Grace)",
      "Sunday",
      "(untitled) (was Old title)",
    ]);
  });

  it("lists each Set link an Agent switched, and switches one off", async () => {
    calls.listAgentChanges.mockResolvedValue([
      change({
        id: "on1",
        action: "link_on",
        target_kind: "set",
        target_id: "s1",
        name: "Sunday",
        set_link_on: true,
      }),
      change({ id: "on2", action: "link_on", target_kind: "set", target_id: "s2", name: "Easter" }),
      change({
        id: "off1",
        action: "link_off",
        target_kind: "set",
        target_id: "s3",
        name: "Advent",
      }),
    ]);
    setLink.switchOffLink.mockReset();
    let finish: () => void = () => {};
    setLink.switchOffLink.mockReturnValue(new Promise<void>((done) => (finish = done)));
    await show();
    const rows = [...part("Recent changes by Agents").querySelectorAll("li")];
    expect(rows[0].textContent).toContain("Sunday");
    expect(rows[0].textContent).toContain("Set link switched on · Set");
    expect(rows[0].querySelectorAll("button")).toHaveLength(1);
    expect(rows[1].textContent).toContain("Switched off");
    expect(rows[1].querySelector("button")).toBeNull();
    expect(rows[2].textContent).toContain("Set link switched off · Set");
    expect(rows[2].querySelector("button")).toBeNull();

    await press(button("Switch off", rows[0]));
    expect(setLink.switchOffLink).toHaveBeenCalledWith("s1");
    expect(calls.undoAgentChange).not.toHaveBeenCalled();
    expect(button("Switching off", rows[0])).toBeTruthy();
    await act(async () => finish());
    const after = [...part("Recent changes by Agents").querySelectorAll("li")];
    expect(after[0].textContent).toContain("Switched off");
    expect(after[0].querySelector("button")).toBeNull();
  });

  it("says why a Set link could not be switched off", async () => {
    calls.listAgentChanges.mockResolvedValue([
      change({ action: "link_on", target_kind: "set", target_id: "s1", set_link_on: true }),
    ]);
    setLink.switchOffLink.mockReset();
    setLink.switchOffLink.mockRejectedValue(new ApiError(404, { message: "Set not found" }));
    await show();
    const row = part("Recent changes by Agents").querySelector("li") as HTMLElement;
    await press(button("Switch off", row));
    expect(part("Recent changes by Agents").textContent).toContain("Set not found");
    expect(button("Switch off", row)).toBeTruthy();
  });

  it("names a made or deleted thing by its title alone, not as a rename", async () => {
    calls.listAgentChanges.mockResolvedValue([
      change({ id: "m1", action: "made", name: "Retitled later", name_before: "First title" }),
      change({ id: "d1", action: "deleted", name: "Back and renamed", name_before: "Old song" }),
      change({ id: "d2", action: "deleted", name: "Purged", target_state: "gone" }),
      change({ id: "c1", name: "Renamed by Agent", name_before: "Amazing Grace" }),
    ]);
    await show();
    const names = [...part("Recent changes by Agents").querySelectorAll("li .truncate")].map(
      (el) => el.textContent,
    );
    expect(names).toEqual([
      "Retitled later",
      "Back and renamed",
      "Purged",
      "Renamed by Agent (was Amazing Grace)",
    ]);
  });

  it("asks about a live Screen before undoing, then resends with force", async () => {
    calls.listAgentChanges.mockResolvedValue([change(), change({ id: "c2", name: "Sunday" })]);
    calls.undoAgentChange.mockImplementation(async (id: string, force: boolean) => {
      if (force) return change({ id, undone_at: NOW });
      throw new ApiError(409, {
        message: "This set is live on a Screen right now",
        live: true,
        changed: id === "c2",
      });
    });
    await show();
    let rows = [...part("Recent changes by Agents").querySelectorAll("li")];
    await press(button("Undo", rows[0]));
    expect(rows[0].textContent).toContain("This is live on a Screen right now. Undo anyway?");
    expect(rows[0].textContent).not.toContain("changed again");
    await press(button("Cancel", rows[0]));

    await press(button("Undo", rows[1]));
    rows = [...part("Recent changes by Agents").querySelectorAll("li")];
    expect(rows[1].textContent).toContain(
      "This is live on a Screen right now, and it was changed again after the Agent's change. Undo anyway?",
    );
    expect(rows[0].textContent).not.toContain("Undo anyway?");
    await press(button("Undo anyway", rows[1]));
    expect(calls.undoAgentChange).toHaveBeenLastCalledWith("c2", true);
    rows = [...part("Recent changes by Agents").querySelectorAll("li")];
    expect(rows[1].textContent).toContain("Undone");
  });

  it("says which Items to restore first when a Set can't be put back whole", async () => {
    calls.listAgentChanges.mockResolvedValue([change({ target_kind: "set", name: "Sunday" })]);
    const refusal =
      "2 of this set's items are in Recently deleted or no longer exist. Restore them first, then undo the change.";
    calls.undoAgentChange.mockRejectedValue(new ApiError(400, refusal));
    await show();
    await press(button("Undo"));
    expect(part("Recent changes by Agents").textContent).toContain(refusal);
    expect(document.body.textContent).not.toContain("Undo anyway?");
    expect(calls.undoAgentChange).toHaveBeenCalledTimes(1);
    expect(button("Undo")).toBeTruthy();
  });

  it("names a person who has left in plain words", async () => {
    calls.listAgentChanges.mockResolvedValue([
      change({
        workspace_kind: "group",
        workspace_name: "Band",
        key_name: "",
        person_name: "Someone who left",
        mine: false,
      }),
    ]);
    await show();
    const row = part("Recent changes by Agents").querySelector("li")!;
    expect(row.textContent).toContain("Item · Band · Unnamed key · Someone who left · 5 minutes");
    expect(button("Undo", row)).toBeTruthy();
  });

  it("shows more changes a page at a time", async () => {
    const at = (n: number) => new Date(Date.parse(NOW) - n * 60000).toISOString();
    const page = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) =>
        change({ id: `c${from + i}`, name: `Song ${from + i}`, created_at: at(from + i) }),
      );
    calls.listAgentChanges.mockImplementation(async (after?: { created_at: string; id: string }) =>
      after ? page(50, 3) : page(0, 50),
    );
    await show();
    expect(calls.listAgentChanges).toHaveBeenCalledWith();
    expect(part("Recent changes by Agents").querySelectorAll("li").length).toBe(50);

    await press(button("Show more"));
    expect(calls.listAgentChanges).toHaveBeenLastCalledWith({ created_at: at(49), id: "c49" });
    const rows = part("Recent changes by Agents").querySelectorAll("li");
    expect(rows.length).toBe(53);
    expect(rows[52].textContent).toContain("Song 52");
    expect(
      [...document.querySelectorAll("button")].some((b) => b.textContent === "Show more"),
    ).toBe(false);
  });

  it("asks before closing while a new key is on show, until it is copied", async () => {
    const made: AgentKeyMade = {
      id: "k-new",
      workspace_id: "p1",
      workspace_name: "Personal",
      workspace_kind: "personal",
      name: "",
      hint: "owk_Newk…ewKe",
      created_at: NOW,
      last_used_at: null,
      secret: "owk_" + "N".repeat(43),
    };
    calls.makeAgentKey.mockResolvedValue(made);
    const closed = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const escape = () =>
      act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
    const closeButton = () =>
      [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find(
        (b) => b.textContent === "Close",
      )!;
    const showFor = async () => {
      await act(async () => root.render(<AgentAccessDialog open onOpenChange={closed} />));
      await act(async () => {});
    };

    await showFor();
    await escape();
    expect(closed).toHaveBeenCalledWith(false);
    closed.mockClear();

    await press(button("Make key"));
    expect(document.querySelector("[data-testid=new-key]")).not.toBeNull();
    await escape();
    expect(closed).not.toHaveBeenCalled();
    expect(asking()?.textContent).toContain("Close without copying the key?");
    expect(asking()?.textContent).toContain("Your new key won't be shown again.");
    await press(button("Cancel", asking()!));
    expect(asking()).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    expect(document.querySelector("[data-testid=new-key]")?.textContent).toContain(made.secret);

    await press(closeButton());
    expect(closed).not.toHaveBeenCalled();
    await press(button("Close", asking()!));
    expect(closed).toHaveBeenCalledWith(false);
    closed.mockClear();

    await press(
      document.querySelector<HTMLButtonElement>(
        "[data-testid=new-key] button[aria-label='Copy key']",
      )!,
    );
    expect(writeText).toHaveBeenCalledWith(made.secret);
    await escape();
    expect(asking()).toBeNull();
    expect(closed).toHaveBeenCalledWith(false);
  });

  it("opens with the chosen Group in Make a key", async () => {
    signIn(workspace("p1", "personal", "owner"), workspace("g1", "group", "admin", "Band"));
    await act(async () =>
      root.render(<AgentAccessDialog open onOpenChange={() => {}} startWorkspaceId="g1" />),
    );
    await act(async () => {});
    const picked = document.querySelector<HTMLSelectElement>("select[aria-label=Workspace]")!;
    expect(picked.value).toBe("g1");
    expect(picked.selectedOptions[0].textContent).toBe("Band");
  });

  it("says the five-key limit is per person", async () => {
    await show();
    expect(part("Make a key").textContent).toContain("Up to 5 keys of your own per workspace.");
  });

  it("offers no more when the first page is not full", async () => {
    calls.listAgentChanges.mockResolvedValue([change()]);
    await show();
    expect(
      [...document.querySelectorAll("button")].some((b) => b.textContent === "Show more"),
    ).toBe(false);
  });

  it("opens Set up your agent on a Muse tab, first, with three steps and a message to paste", async () => {
    await show();
    const setup = part("Set up your agent");
    const tabs = [...setup.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Muse",
      "Claude Code",
      "Codex",
      "Claude Desktop",
      "Cursor",
    ]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    const steps = [...document.querySelectorAll("[data-testid=muse-steps] li")].map(
      (li) => li.textContent,
    );
    expect(steps).toEqual([
      "Make a key above.",
      "Copy the message below. It carries this site's address and your new key.",
      "Open a new chat in Muse, paste the message and send it. When Muse asks to connect, say yes.",
    ]);
    const message = setupBox("Copy Muse message").textContent!;
    expect(message).toContain(`${window.location.origin}/api/mcp`);
    expect(message).toContain("Authorization: Bearer <your Agent key>");
    expect(setup.textContent).toContain(
      "Make a key first: the message then carries it, ready to paste.",
    );
    expect(document.querySelector("[role=dialog]")!.textContent).toContain(
      "Let an AI agent such as Muse, Claude Code, Codex, Cursor or Claude Desktop build songs,",
    );
  });

  it("puts a new key into the Muse message, and copying it counts as copying the key", async () => {
    const made: AgentKeyMade = {
      id: "k-new",
      workspace_id: "p1",
      workspace_name: "Personal",
      workspace_kind: "personal",
      name: "",
      hint: "owk_Muse…Muse",
      created_at: NOW,
      last_used_at: null,
      secret: "owk_" + "M".repeat(43),
    };
    calls.makeAgentKey.mockResolvedValue(made);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await show();
    await press(button("Make key"));
    const setup = part("Set up your agent");
    expect(setupBox("Copy Muse message").textContent).toContain(
      `Authorization: Bearer ${made.secret}`,
    );
    await press(setup.querySelector<HTMLButtonElement>("button[aria-label='Copy Muse message']")!);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(made.secret));
    await press(button("Claude Code", setup));
    expect(setupBox("Copy Claude Code setup").textContent).toContain(
      "claude mcp add --transport http",
    );
  });
});
