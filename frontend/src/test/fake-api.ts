import { vi } from "vitest";

type Row = Record<string, unknown> & { id: string; version: number };

export type FakeApi = {
  items: Map<string, Row>;
  sets: Map<string, Row>;
  calls: { method: string; path: string; body: unknown; keepalive?: boolean }[];
  personalId: string;
  settings: Record<string, unknown>;
  groupId: string;
  groupSettings: Record<string, unknown>;
  failNext: (status: number, detail?: unknown) => void;
  bumpItem: (id: string, patch: Record<string, unknown>) => void;
  hold: (method: string, path: RegExp) => () => void;
  holdAfterRead: (path: RegExp) => () => void;
};

const now = () => new Date().toISOString();

export function installFakeApi(opts: { group?: boolean } = {}): FakeApi {
  const personalId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const items = new Map<string, Row>();
  const sets = new Map<string, Row>();
  const calls: FakeApi["calls"] = [];
  const settings: Record<string, unknown> = {};
  const groupId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const groupSettings: Record<string, unknown> = {};
  const group = () => ({
    id: groupId,
    kind: "group",
    name: "Church",
    role: "owner",
    plan: "free",
    settings: groupSettings,
    created_at: now(),
    owner_id: userId,
  });
  let fail: { status: number; detail?: unknown } | null = null;
  type Hold = { method: string; path: RegExp; gate: Promise<void> };
  const holds: Hold[] = [];
  const readHolds: Hold[] = [];
  const wait = async (list: Hold[], method: string, path: string) => {
    for (const h of [...list]) if (h.method === method && h.path.test(path)) await h.gate;
  };
  const holder = (list: Hold[]) => (method: string, path: RegExp) => {
    let release = () => {};
    const entry = { method, path, gate: new Promise<void>((r) => (release = r)) };
    list.push(entry);
    return () => {
      list.splice(list.indexOf(entry), 1);
      release();
    };
  };

  const json = (status: number, body: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

  const setOut = (s: Row) => ({
    ...s,
    entries: (s.entries as Row[]).filter((e) => items.has(e.item_id as string)),
  });

  const handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://ow.test");
    const method = (init?.method ?? "GET").toUpperCase();
    const path = url.pathname.replace(/^\/api/, "");
    const body = init?.body && typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body, keepalive: init?.keepalive });
    await wait(holds, method, path);
    if (fail) {
      const f = fail;
      fail = null;
      return json(f.status, { detail: f.detail ?? "failed" });
    }
    if (path === "/config")
      return json(200, {
        signin: "local",
        liveChannel: "local",
        supabaseUrl: "",
        supabasePublishableKey: "",
        providers: [],
        youversion: false,
      });
    if (path === "/me")
      return json(200, {
        user: { id: userId, email: "ada@example.test", display_name: "Ada" },
        workspaces: [
          {
            id: personalId,
            kind: "personal",
            name: "Personal",
            role: "owner",
            plan: "free",
            settings,
            created_at: now(),
            owner_id: userId,
          },
          ...(opts.group ? [group()] : []),
        ],
      });
    const sm = path.match(/^\/workspaces\/([^/]+)\/settings$/);
    if (sm && method === "PATCH" && sm[1] === groupId) {
      Object.assign(groupSettings, body.settings);
      return json(200, group());
    }
    if (sm && method === "PATCH") {
      Object.assign(settings, body.settings);
      return json(200, {
        id: personalId,
        kind: "personal",
        name: "Personal",
        role: "owner",
        plan: "free",
        settings,
        created_at: now(),
        owner_id: userId,
      });
    }
    let m = path.match(/^\/workspaces\/([^/]+)\/items$/);
    if (m && method === "GET") {
      const listed = [...items.values()];
      await wait(readHolds, method, path);
      return json(200, listed);
    }
    if (m && method === "POST") {
      const row: Row = {
        id: body.id,
        workspace_id: m[1],
        kind: body.kind,
        title: body.title,
        content: body.content,
        format: 1,
        version: 1,
        created_by: userId,
        updated_by: userId,
        created_at: now(),
        updated_at: now(),
        deleted_at: null,
      };
      items.set(row.id, row);
      return json(201, row);
    }
    m = path.match(/^\/items\/([^/]+)$/);
    if (m && method === "PUT") {
      const row = items.get(m[1]);
      if (!row) return json(404, { detail: "Item not found" });
      if (row.version !== body.version)
        return json(409, { detail: { message: "Someone else saved this item.", current: row } });
      const next = {
        ...row,
        kind: body.kind ?? row.kind,
        title: body.title,
        content: body.content,
        version: row.version + 1,
      };
      items.set(row.id, next);
      return json(200, next);
    }
    if (m && method === "DELETE") {
      items.delete(m[1]);
      return json(204, undefined);
    }
    m = path.match(/^\/workspaces\/([^/]+)\/sets$/);
    if (m && method === "GET") {
      const listed = [...sets.values()].map(setOut);
      await wait(readHolds, method, path);
      return json(200, listed);
    }
    if (m && method === "POST") {
      const missing = (body.entries as Row[]).some((e) => !items.has(e.item_id as string));
      if (missing) return json(400, { detail: "An item in this set isn't in this workspace" });
      const row: Row = {
        id: body.id,
        workspace_id: m[1],
        title: body.title,
        version: 1,
        entries: (body.entries as Row[]).map((e, i) => ({
          arrangement: null,
          hidden_sections: null,
          ...e,
          id: e.id ?? crypto.randomUUID(),
          position: i,
        })),
        live: null,
        link: null,
        created_at: now(),
        updated_at: now(),
        deleted_at: null,
      };
      sets.set(row.id, row);
      return json(201, setOut(row));
    }
    m = path.match(/^\/sets\/([^/]+)$/);
    if (m && method === "PUT") {
      const row = sets.get(m[1]);
      if (!row) return json(404, { detail: "Set not found" });
      if (row.version !== body.version)
        return json(409, { detail: { message: "Someone else changed this set.", current: row } });
      const missing = (body.entries as Row[]).some((e) => !items.has(e.item_id as string));
      if (missing) return json(400, { detail: "An item in this set isn't in this workspace" });
      const next = {
        ...row,
        title: body.title,
        version: row.version + 1,
        entries: (body.entries as Row[]).map((e, i) => ({
          ...e,
          id: e.id ?? crypto.randomUUID(),
          position: i,
        })),
      };
      sets.set(row.id, next);
      return json(200, setOut(next));
    }
    if (m && method === "GET") return json(200, { ...setOut(sets.get(m[1])!), items: [] });
    if (m && method === "DELETE") {
      sets.delete(m[1]);
      return json(204, undefined);
    }
    return json(404, { detail: `No fake for ${method} ${path}` });
  };

  vi.stubGlobal("fetch", vi.fn(handler));
  return {
    items,
    sets,
    calls,
    personalId,
    settings,
    groupId,
    groupSettings,
    failNext: (status, detail) => {
      fail = { status, detail };
    },
    bumpItem: (id, patch) => {
      const row = items.get(id)!;
      items.set(id, { ...row, ...patch, version: row.version + 1 });
    },
    hold: holder(holds),
    holdAfterRead: (path) => holder(readHolds)("GET", path),
  };
}
