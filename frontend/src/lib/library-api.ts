import { ApiError, del, get, post, put } from "@/api/client";
import type { EntryIn, ItemKind, ItemOut, LiveOut, SetLinkOut, SetOut } from "@/api/types";
import { notify } from "./notice";
import type { Gathering, Set as PhytoSet } from "./types";

const NOT_CONTENT = new Set([
  "id",
  "name",
  "kind",
  "createdAt",
  "updatedAt",
  "group_id",
  "groupIds",
  "shared",
  "shared_by",
  "addedById",
  "addedBy",
]);

export type WorkspaceRef = { id: string; kind: "personal" | "group" };

export function itemKind(kind: string): ItemKind {
  return kind === "song" || kind === "scripture" || kind === "media" || kind === "message"
    ? kind
    : "message";
}

export function contentOf(s: PhytoSet): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) {
    if (!NOT_CONTENT.has(k) && v !== undefined) out[k] = v;
  }
  out.slides = (s.slides ?? []).map((sl) => {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(sl)) if (v !== undefined) clean[k] = v;
    return clean;
  });
  return out;
}

export function itemToSet(i: ItemOut, ws: WorkspaceRef): PhytoSet {
  const { format: _format, ...content } = i.content as Record<string, unknown>;
  return {
    ...(content as Partial<PhytoSet>),
    slides: (content.slides as PhytoSet["slides"]) ?? [],
    id: i.id,
    name: i.title,
    kind: i.kind,
    group_id: ws.kind === "group" ? ws.id : null,
    groupIds: ws.kind === "group" ? [ws.id] : undefined,
    addedById: i.created_by,
    addedBy: i.added_by ?? null,
    createdAt: Date.parse(i.created_at),
    updatedAt: Date.parse(i.updated_at),
  };
}

export type SetMeta = {
  version: number;
  entryPairs: [string, string][];
  live: SetOut["live"];
  link: SetOut["link"];
};

export function setToGathering(s: SetOut, ws: WorkspaceRef): Gathering {
  return {
    id: s.id,
    name: s.title,
    setIds: s.entries.map((e) => e.item_id),
    share_token: s.link?.code ?? "",
    group_id: ws.kind === "group" ? ws.id : null,
    is_live: !!s.live,
    live_started_at: s.live ? Date.parse(s.live.started_at) : null,
    addedById: s.created_by,
    addedBy: s.added_by,
    createdAt: Date.parse(s.created_at),
    updatedAt: Date.parse(s.updated_at),
  };
}

export function sectionsOf(s: SetOut) {
  const hidden: Record<string, string[]> = {};
  const arranged: Record<string, string[]> = {};
  for (const e of s.entries) {
    if (e.hidden_sections?.length) hidden[e.item_id] = e.hidden_sections;
    if (e.arrangement?.length) arranged[e.item_id] = e.arrangement;
  }
  return { hidden, arranged };
}

export const listItems = (wsId: string, since?: string) =>
  get<ItemOut[]>(`/workspaces/${wsId}/items${since ? `?since=${encodeURIComponent(since)}` : ""}`);

export const listSets = (wsId: string) => get<SetOut[]>(`/workspaces/${wsId}/sets`);

type Job = () => Promise<void>;

class Queue {
  private chains = new Map<string, Promise<void>>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private waiting = new Map<string, Job>();
  private dirty = new Set<string>();
  private listeners = new Set<() => void>();

  pending(id: string) {
    return this.dirty.has(id) || this.timers.has(id);
  }

  busy() {
    return this.dirty.size > 0 || this.timers.size > 0;
  }

  onIdle(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  schedule(id: string, job: Job, delay = 400) {
    this.dirty.add(id);
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.waiting.set(id, job);
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id);
        this.waiting.delete(id);
        void this.run(id, job);
      }, delay),
    );
  }

  now(id: string, job: Job) {
    this.cancel(id);
    this.dirty.add(id);
    return this.run(id, job);
  }

  cancel(id: string) {
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.timers.delete(id);
    this.waiting.delete(id);
  }

  flush(only?: string) {
    for (const [id, job] of [...this.waiting]) {
      if (only === undefined || id === only) void this.now(id, job).catch(() => {});
    }
  }

  async settle(id: string) {
    await this.chains.get(id);
  }

  private run(id: string, job: Job): Promise<void> {
    const prev = this.chains.get(id) ?? Promise.resolve();
    const next = prev.then(async () => {
      if (this.timers.has(id)) return;
      await job();
      if (!this.timers.has(id)) this.dirty.delete(id);
    });
    const safe = next.catch(() => {});
    this.chains.set(id, safe);
    void safe.then(() => {
      if (this.chains.get(id) === safe) this.chains.delete(id);
      if (!this.busy()) this.listeners.forEach((l) => l());
    });
    return next;
  }
}

export const itemQueue = new Queue();
export const setQueue = new Queue();

if (typeof window !== "undefined") {
  const flushQueues = () => {
    itemQueue.flush();
    setQueue.flush();
  };
  window.addEventListener("beforeunload", flushQueues);
  window.addEventListener("pagehide", flushQueues);
}

export const itemVersions = new Map<string, number>();
export const setMeta = new Map<string, SetMeta>();
const created = new Set<string>();
const savedAt = new Map<string, number>();
const removing = new Set<string>();
const removedAt = new Map<string, number>();
let saves = 0;

export function saveMark() {
  return saves;
}

export function savedSince(id: string, mark: number) {
  return (savedAt.get(id) ?? 0) > mark;
}

export function removedSince(id: string, mark: number) {
  return removing.has(id) || (removedAt.get(id) ?? 0) > mark;
}

export function markKnown(id: string) {
  created.add(id);
}

let failures = 0;

function retryDelay() {
  return Math.min(60_000, 1000 * 2 ** Math.min(failures, 6));
}

export type SaveHooks = {
  currentItem: (id: string) => PhytoSet | undefined;
  adoptItem: (item: ItemOut, fromElsewhere?: boolean) => void;
  currentSet: (id: string) => Gathering | undefined;
  adoptSet: (s: SetOut) => void;
  entriesFor: (id: string) => EntryIn[];
  workspaceOf: (id: string) => string | null;
  onStatus: (busy: boolean) => void;
};

let hooks: SaveHooks | null = null;

export function installSaveHooks(h: SaveHooks) {
  hooks = h;
}

function handleError(e: unknown, retry: () => void, conflict: (current: unknown) => void) {
  if (e instanceof ApiError) {
    if (e.status === 0 || e.status >= 500) {
      failures += 1;
      setTimeout(retry, retryDelay());
      return;
    }
    if (e.status === 409 && e.current) {
      notify(e.message, "error");
      conflict(e.current);
      return;
    }
    notify(e.message, "error");
    return;
  }
  notify("Something went wrong saving your change.", "error");
}

export function saveItem(id: string, immediate = false) {
  const job = async () => {
    const h = hooks;
    const s = h?.currentItem(id);
    if (!h || !s) return;
    const body = { title: s.name, content: contentOf(s) };
    try {
      let out: ItemOut;
      if (!created.has(id)) {
        const ws = h.workspaceOf(id);
        if (!ws) return;
        out = await post<ItemOut>(
          `/workspaces/${ws}/items`,
          {
            ...body,
            id,
            kind: itemKind(s.kind),
          },
          { keepalive: true },
        );
        created.add(id);
      } else {
        out = await put<ItemOut>(
          `/items/${id}`,
          { ...body, kind: itemKind(s.kind), version: itemVersions.get(id) ?? 1 },
          { keepalive: true },
        );
      }
      failures = 0;
      savedAt.set(id, ++saves);
      itemVersions.set(id, out.version);
    } catch (e) {
      handleError(
        e,
        () => saveItem(id),
        (current) => {
          const item = current as ItemOut;
          itemVersions.set(id, item.version);
          h.adoptItem(item, true);
        },
      );
    }
  };
  hooks?.onStatus(true);
  return immediate ? itemQueue.now(id, job) : (itemQueue.schedule(id, job), Promise.resolve());
}

export function saveSet(id: string, immediate = false) {
  const job = async () => {
    const h = hooks;
    const g = h?.currentSet(id);
    if (!h || !g) return;
    for (const itemId of new Set(g.setIds)) await itemQueue.settle(itemId);
    const entries = h.entriesFor(id);
    try {
      let out: SetOut;
      if (!created.has(id)) {
        const ws = h.workspaceOf(id);
        if (!ws) return;
        out = await post<SetOut>(
          `/workspaces/${ws}/sets`,
          { id, title: g.name, entries },
          { keepalive: true },
        );
        created.add(id);
      } else {
        out = await put<SetOut>(
          `/sets/${id}`,
          {
            title: g.name,
            entries,
            version: setMeta.get(id)?.version ?? 1,
          },
          { keepalive: true },
        );
      }
      failures = 0;
      savedAt.set(id, ++saves);
      rememberSet(out);
    } catch (e) {
      handleError(
        e,
        () => saveSet(id),
        (current) => {
          const s = current as SetOut;
          rememberSet(s);
          h.adoptSet(s);
        },
      );
    }
  };
  hooks?.onStatus(true);
  return immediate ? setQueue.now(id, job) : (setQueue.schedule(id, job), Promise.resolve());
}

export function rememberSet(s: SetOut) {
  created.add(s.id);
  setMeta.set(s.id, {
    version: s.version,
    entryPairs: s.entries.map((e) => [e.item_id, e.id]),
    live: s.live,
    link: s.link,
  });
}

async function whileRemoving(id: string, remove: () => Promise<void>) {
  removing.add(id);
  try {
    await remove();
  } finally {
    removing.delete(id);
  }
}

export function removeItem(id: string) {
  return whileRemoving(id, async () => {
    itemQueue.cancel(id);
    await itemQueue.settle(id);
    if (!created.has(id)) return;
    await del(`/items/${id}`);
    removedAt.set(id, ++saves);
    itemVersions.delete(id);
  });
}

export function removeSet(id: string) {
  return whileRemoving(id, async () => {
    setQueue.cancel(id);
    await setQueue.settle(id);
    if (!created.has(id)) return;
    await del(`/sets/${id}`);
    removedAt.set(id, ++saves);
    setMeta.delete(id);
  });
}

export async function startLive(
  setId: string,
  control?: { device: string; slot: "computer" | "phone"; take: boolean },
): Promise<LiveOut> {
  await setQueue.settle(setId);
  if (!created.has(setId)) await saveSet(setId, true);
  return post<LiveOut>(`/sets/${setId}/live`, control);
}

export const endLive = (liveId: string) => post<LiveOut>(`/live/${liveId}/end`);

export async function ensureSetLink(setId: string, replace = false): Promise<SetLinkOut> {
  await setQueue.settle(setId);
  if (!created.has(setId)) await saveSet(setId, true);
  return put<SetLinkOut>(`/sets/${setId}/link${replace ? "?replace=true" : ""}`);
}

export const switchOffSetLink = (setId: string) => del<void>(`/sets/${setId}/link`);

export function flushAll(): Promise<void> {
  return new Promise((resolve) => {
    if (!itemQueue.busy() && !setQueue.busy()) return resolve();
    const done = () => {
      if (!itemQueue.busy() && !setQueue.busy()) {
        offA();
        offB();
        resolve();
      }
    };
    const offA = itemQueue.onIdle(done);
    const offB = setQueue.onIdle(done);
  });
}

export function busy() {
  return itemQueue.busy() || setQueue.busy();
}

export function onIdle(fn: () => void) {
  const a = itemQueue.onIdle(() => !busy() && fn());
  const b = setQueue.onIdle(() => !busy() && fn());
  return () => {
    a();
    b();
  };
}

export function resetLibraryApi() {
  itemVersions.clear();
  setMeta.clear();
  created.clear();
  savedAt.clear();
  removing.clear();
  removedAt.clear();
}
