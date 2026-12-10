import { del, get, post } from "@/api/client";
import type { AgentChangeOut, AgentKeyMade, AgentKeyOut, GroupAgentKeyOut } from "@/api/types";
import { useLibrary } from "./store";

export const SERVER_NAME = "openworship";
export const MCP_REMOTE = "mcp-remote@0.17.2";
export const KEY_PLACEHOLDER = "<your Agent key>";

export type Client = "muse" | "claude-code" | "codex" | "claude-desktop" | "cursor";

export const MUSE_STEPS = [
  "Make a key above.",
  "Copy the message below. It carries this site's address and your new key.",
  "Open a new chat in Muse, paste the message and send it. When Muse asks to connect, say yes.",
];

export const CLIENTS: { id: Client; label: string; where: string }[] = [
  { id: "muse", label: "Muse", where: "Paste this message into a new chat in Muse" },
  { id: "claude-code", label: "Claude Code", where: "Run in a terminal" },
  { id: "codex", label: "Codex", where: "Add to ~/.codex/config.toml" },
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    where: "Add to claude_desktop_config.json (needs Node.js), then restart Claude Desktop",
  },
  { id: "cursor", label: "Cursor", where: "Add to ~/.cursor/mcp.json" },
];

export function mcpAddress(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/mcp`;
}

export function setupLine(client: Client, address: string, key = KEY_PLACEHOLDER): string {
  switch (client) {
    case "muse":
      return [
        "Please connect to OpenWorship for me as a custom connector, so you can make songs, scripture, messages and Sets in my account.",
        "",
        "It is an MCP server that uses Streamable HTTP, at this address:",
        address,
        "",
        "Send this header with every request:",
        `Authorization: Bearer ${key}`,
        "",
        "When it is connected, tell me which tools you found, and save the connector so I can use it again.",
      ].join("\n");
    case "claude-code":
      return `claude mcp add --transport http ${SERVER_NAME} ${address} --header "Authorization: Bearer ${key}"`;
    case "codex":
      return [
        `[mcp_servers.${SERVER_NAME}]`,
        `url = "${address}"`,
        `http_headers = { "Authorization" = "Bearer ${key}" }`,
      ].join("\n");
    case "claude-desktop":
      return JSON.stringify(
        {
          mcpServers: {
            [SERVER_NAME]: {
              command: "npx",
              args: ["-y", MCP_REMOTE, address, "--header", "Authorization:${OW_AGENT_AUTH}"],
              env: { OW_AGENT_AUTH: `Bearer ${key}` },
            },
          },
        },
        null,
        2,
      );
    case "cursor":
      return JSON.stringify(
        {
          mcpServers: {
            [SERVER_NAME]: { url: address, headers: { Authorization: `Bearer ${key}` } },
          },
        },
        null,
        2,
      );
  }
}

export const listAgentKeys = () => get<AgentKeyOut[]>("/agent-keys");

export const makeAgentKey = (workspaceId: string, name: string) =>
  post<AgentKeyMade>("/agent-keys", { workspace_id: workspaceId, name });

export const switchOffAgentKey = (id: string) => del(`/agent-keys/${id}`);

export const listGroupAgentKeys = (workspaceId: string) =>
  get<GroupAgentKeyOut[]>(`/workspaces/${workspaceId}/agent-keys`);

export const CHANGES_PAGE = 50;

export const listAgentChanges = (after?: { created_at: string; id: string }) =>
  get<AgentChangeOut[]>(
    `/agent-changes?limit=${CHANGES_PAGE}${
      after
        ? `&before=${encodeURIComponent(after.created_at)}&last_id=${encodeURIComponent(after.id)}`
        : ""
    }`,
  );

export function changeName(c: Pick<AgentChangeOut, "action" | "name" | "name_before">): string {
  const name = c.name || "(untitled)";
  const renamed = c.action === "changed" && c.name_before && c.name_before !== c.name;
  return renamed ? `${name} (was ${c.name_before})` : name;
}

export interface ChangeShown {
  word: "Made" | "Changed" | "Deleted" | "Set link switched on" | "Set link switched off";
  state: string | null;
  button: "Undo" | "Restore" | "Switch off" | null;
}

export function changeShown(
  c: Pick<AgentChangeOut, "action" | "undone_at" | "target_state" | "set_link_on">,
): ChangeShown {
  const where =
    c.target_state === "deleted"
      ? "In Recently deleted"
      : c.target_state === "gone"
        ? "No longer exists"
        : null;
  if (c.action === "made") return { word: "Made", state: where, button: null };
  if (c.action === "link_off") return { word: "Set link switched off", state: where, button: null };
  if (c.action === "link_on") {
    if (where) return { word: "Set link switched on", state: where, button: null };
    return c.set_link_on
      ? { word: "Set link switched on", state: null, button: "Switch off" }
      : { word: "Set link switched on", state: "Switched off", button: null };
  }
  if (c.action === "deleted") {
    if (c.undone_at || c.target_state === "present") {
      return { word: "Deleted", state: "Restored", button: null };
    }
    return c.target_state === "gone"
      ? { word: "Deleted", state: where, button: null }
      : { word: "Deleted", state: null, button: "Restore" };
  }
  if (c.undone_at) return { word: "Changed", state: "Undone", button: null };
  return where
    ? { word: "Changed", state: where, button: null }
    : { word: "Changed", state: null, button: "Undo" };
}

export function undoQuestion(detail: unknown): string {
  const d = (detail && typeof detail === "object" ? detail : {}) as {
    live?: unknown;
    changed?: unknown;
  };
  if (d.live === true && d.changed === true) {
    return "This is live on a Screen right now, and it was changed again after the Agent's change. Undo anyway?";
  }
  if (d.live === true) return "This is live on a Screen right now. Undo anyway?";
  return "This was changed again after the Agent's change. Undo anyway?";
}

export async function undoAgentChange(id: string, force = false): Promise<AgentChangeOut> {
  const change = await post<AgentChangeOut>(
    `/agent-changes/${id}/undo${force ? "?force=true" : ""}`,
  );
  void useLibrary
    .getState()
    .refreshLibrary()
    .catch(() => {});
  return change;
}

export function ownsGroup(ws: { kind: string; role?: string | null }): boolean {
  return ws.kind === "group" && ws.role === "owner";
}

export function agoLabel(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60000);
  if (minutes < 2) return "Just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function madeLabel(iso: string): string {
  return `Made ${new Date(iso).toLocaleDateString()}`;
}

export function lastUsedLabel(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "Never used";
  const minutes = Math.floor((now - Date.parse(iso)) / 60000);
  if (minutes < 2) return "Used just now";
  if (minutes < 60) return `Used ${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Used ${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `Used ${days} day${days === 1 ? "" : "s"} ago`;
  return `Used ${new Date(iso).toLocaleDateString()}`;
}

export function mayMakeKey(ws: { kind: string; role?: string | null }): boolean {
  return ws.kind === "personal" || ws.role === "owner" || ws.role === "admin";
}
