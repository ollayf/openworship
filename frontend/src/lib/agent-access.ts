import { del, get, post } from "@/api/client";
import type { AgentKeyMade, AgentKeyOut } from "@/api/types";

export const SERVER_NAME = "openworship";
export const MCP_REMOTE = "mcp-remote@0.17.2";
export const KEY_PLACEHOLDER = "<your Agent key>";

export type Client = "claude-code" | "codex" | "claude-desktop" | "cursor";

export const CLIENTS: { id: Client; label: string; where: string }[] = [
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
