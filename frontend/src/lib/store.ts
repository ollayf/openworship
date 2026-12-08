import { refreshAfterGo } from "./live-refresh";
import { liveIsStale } from "./live-stale";
import { create } from "zustand";
import type {
  Background,
  Set as PhytoSet,
  Slide,
  LiveState,
  Gathering,
  SetTemplate,
} from "./types";
import type { EntryIn, ItemOut, LiveOut, SetOut, WorkspaceOut } from "@/api/types";
import { post } from "@/api/client";
import {
  BACKGROUND_KEY,
  parseBackground,
  readLocalBackground,
  sameBackground,
  writeLocalBackground,
} from "./background";
import { MEDIA_LINK_REFRESH_MS } from "./media-links";
import { DEFAULT_SCRIPTURE_TEMPLATE, DEFAULT_SONG_TEMPLATE, sameTemplate } from "./slide-settings";
import { lookOf, readDeviceLook, writeDeviceLook } from "./workspace-look";
import { useAuthStore } from "./authStore";
import {
  busy as saving,
  endLive,
  installSaveHooks,
  itemQueue,
  itemToSet,
  itemVersions,
  listItems,
  listSets,
  markKnown,
  onIdle,
  rememberSet,
  removeItem,
  removeSet,
  removedSince,
  resetLibraryApi,
  saveItem,
  saveMark,
  saveSet,
  savedSince,
  sectionsOf,
  setMeta,
  setQueue,
  setToGathering,
  startLive,
  type WorkspaceRef,
} from "./library-api";
import {
  clearMe,
  deleteGroup,
  groupsOf,
  leaveGroup,
  loadMe,
  patchWorkspaceSettings,
  personalWorkspace,
  useWorkspaces,
  workspaceById,
  type MyGroup,
} from "./workspaces";
import { isLiveNow } from "./live-session";
import {
  DEFAULT_WORKSPACE_SETTINGS,
  readLocalPersonalSettings,
  workspaceSettingsFromJson,
  writeLocalPersonalSettings,
  type WorkspaceSettings,
} from "./workspace-settings";
import { isInlineImage } from "./image-upload";
import { moveSlideKeepingSections, movedSlideId } from "./sections";
import { hasInlineImages, migrateSetImagesToR2 } from "./migrate-images";
import { hapticRhythm } from "./haptics";
import { notify } from "./notice";
import { useSyncStatusStore } from "./sync-status";

export type { MyGroup } from "./workspaces";

function uid() {
  return crypto.randomUUID();
}

const TEMPLATE_KEY = "song-template-v1";
const SCRIPTURE_TEMPLATE_KEY = "scripture-template-v1";
const FADE_KEY = "fade-ms-v1";
const WORKSPACE_KEY = "active-workspace-v1";
const WORKSPACE_NAME_KEY = "active-workspace-name-v1";

function readSongTemplate(): SetTemplate {
  if (typeof window === "undefined") return { ...DEFAULT_SONG_TEMPLATE };
  try {
    const raw = localStorage.getItem(TEMPLATE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { ...DEFAULT_SONG_TEMPLATE };
}

function readScriptureTemplate(): SetTemplate {
  if (typeof window === "undefined") return { ...DEFAULT_SCRIPTURE_TEMPLATE };
  try {
    const raw = localStorage.getItem(SCRIPTURE_TEMPLATE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { ...DEFAULT_SCRIPTURE_TEMPLATE };
}

function readFadeMs(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = localStorage.getItem(FADE_KEY);
    if (raw) return Number(raw);
  } catch {}
  return 0;
}

function readActiveWorkspace(): string {
  if (typeof window === "undefined") return "personal";
  try {
    return localStorage.getItem(WORKSPACE_KEY) || "personal";
  } catch {
    return "personal";
  }
}

function readActiveWorkspaceName(): string {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem(WORKSPACE_NAME_KEY) || "";
  } catch {
    return "";
  }
}

function keepFirstSection(slides: Slide[], orphaned?: string): Slide[] {
  const carrier = slides.findIndex((sl) => sl.sectionBefore !== undefined);
  if (carrier < 0) {
    return orphaned !== undefined && slides[0]
      ? slides.map((sl, i) => (i === 0 ? { ...sl, sectionBefore: orphaned } : sl))
      : slides;
  }
  if (carrier === 0) return slides;
  const name = slides[carrier].sectionBefore;
  return slides.map((sl, i) => {
    if (i === carrier) {
      const { sectionBefore: _drop, ...rest } = sl;
      return rest;
    }
    return i === 0 ? { ...sl, sectionBefore: name } : sl;
  });
}

function purgeUploadedMedia(slides: Slide[], workspaceId: string | null): void {
  if (!workspaceId) return;
  const urls = [
    ...slides
      .filter((sl) => sl.kind === "video" && sl.videoSource === "file" && sl.videoUrl)
      .map((sl) => sl.videoUrl as string),
    ...slides
      .filter((sl) => sl.imageUrl && !isInlineImage(sl.imageUrl))
      .map((sl) => sl.imageUrl as string),
  ];
  for (const url of urls) {
    post(`/workspaces/${workspaceId}/media/delete`, { url }).catch(() => {});
  }
}

export async function flushPushes(): Promise<boolean> {
  const { flushAll } = await import("./library-api");
  await flushAll();
  return true;
}

export function pushLater(_ids: { sets?: string[]; gatherings?: string[] }): void {}

interface LibraryState {
  sets: Record<string, PhytoSet>;
  order: string[];
  gatherings: Record<string, Gathering>;
  gatheringOrder: string[];
  libraryLoaded: boolean;
  activeWorkspace: string;
  activeWorkspaceName: string;
  setActiveWorkspace: (ws: string) => Promise<void>;
  groups: MyGroup[];
  loadGroups: () => Promise<void>;
  workspaceSettings: WorkspaceSettings;
  refreshWorkspaceSettings: () => Promise<void>;
  updateWorkspaceSettings: (patch: Partial<WorkspaceSettings>) => Promise<boolean>;
  shareSetsToGroup: (setIds: string[], groupId: string) => Promise<void>;
  unshareSetFromGroup: (setId: string, groupId: string) => Promise<void>;
  shareCatalogueToGroup: (groupId: string) => Promise<void>;
  copySetsToWorkspace: (setIds: string[], workspaceId: string) => Promise<number>;
  leaveGroupById: (groupId: string) => Promise<boolean>;
  deleteGroupById: (groupId: string) => Promise<boolean>;
  _afterLeaveOrDeleteGroup: (groupId: string, mode: "leave" | "delete") => Promise<void>;
  songTemplate: SetTemplate;
  setSongTemplate: (patch: SetTemplate) => void;
  scriptureTemplate: SetTemplate;
  setScriptureTemplate: (patch: SetTemplate) => void;
  background: Background;
  setBackground: (patch: Partial<Background>) => void;
  refreshBackground: () => Promise<void>;
  refreshSlideSettings: () => Promise<void>;
  fadeMs: number;
  setFadeMs: (ms: number) => void;
  createSet: (set: Omit<PhytoSet, "id" | "createdAt" | "updatedAt">) => string;
  updateSet: (id: string, patch: Partial<PhytoSet>) => void;
  deleteSet: (id: string) => void;
  deleteSets: (ids: string[]) => Promise<void>;
  addSlide: (setId: string, slide: Omit<Slide, "id">) => string;
  updateSlide: (setId: string, slideId: string, patch: Partial<Slide>) => void;
  removeSlide: (setId: string, slideId: string) => void;
  reorderSlides: (
    setId: string,
    ids: string[],
    drop?: { movedId: string; joinAfterId?: string },
  ) => void;
  createGathering: (name: string) => string;
  renameGathering: (id: string, name: string) => void;
  deleteGathering: (id: string) => void;
  addSetToGathering: (gatheringId: string, setId: string) => void;
  removeSetFromGathering: (gatheringId: string, setIdOrIndex: string | number) => void;
  reorderGatheringSets: (gatheringId: string, setIds: string[]) => void;
  goLive: (gatheringId: string) => Promise<void>;
  markLive: (gatheringId: string, live: LiveOut | null) => void;
  endSession: (gatheringId: string) => Promise<void>;
  pushHiddenSections: (gatheringId: string, hiddenBySet: Record<string, string[]>) => Promise<void>;
  pushArrangements: (gatheringId: string, bySet: Record<string, string[]>) => Promise<void>;
  refreshLiveState: () => Promise<void>;
  nullLocalLiveState: () => Promise<void>;
  loadFromDb: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  resetLibrary: () => void;
  migrateInlineImages: () => Promise<void>;
}

let imageMigrationRunning = false;
let settingsEpoch = 0;
const homes = new Map<string, string>();
const awaitingWorkspace = new Set<string>();
const lastSince = new Map<string, string>();
const loadedWorkspaces = new Set<string>();
const lastFull = new Map<string, number>();

function signedIn() {
  return !!useAuthStore.getState().session;
}

function maybeSignedIn() {
  return signedIn() || useAuthStore.getState().isLoading;
}

function signInChecked(): Promise<void> {
  if (signedIn() || !useAuthStore.getState().isLoading) return Promise.resolve();
  return new Promise((resolve) => {
    const off = useAuthStore.subscribe((s) => {
      if (s.isLoading && !s.session) return;
      off();
      resolve();
    });
  });
}

function rememberHome(id: string, ref: WorkspaceRef | null) {
  if (ref) homes.set(id, ref.id);
  else if (maybeSignedIn()) {
    awaitingWorkspace.add(id);
    void signInChecked().then(() => {
      if (!signedIn()) awaitingWorkspace.delete(id);
    });
  }
}

function onlyAwaiting<T>(rec: Record<string, T>): Record<string, T> {
  const kept: Record<string, T> = {};
  for (const id of awaitingWorkspace) if (rec[id]) kept[id] = rec[id];
  return kept;
}

function claimAwaiting(ref: WorkspaceRef) {
  if (!awaitingWorkspace.size) return;
  const ids = [...awaitingWorkspace];
  awaitingWorkspace.clear();
  for (const id of ids) homes.set(id, ref.id);
  if (ref.kind === "group") {
    useLibrary.setState((s) => {
      const sets = { ...s.sets };
      const gatherings = { ...s.gatherings };
      for (const id of ids) {
        if (sets[id]) sets[id] = { ...sets[id], group_id: ref.id, groupIds: [ref.id] };
        if (gatherings[id]) gatherings[id] = { ...gatherings[id], group_id: ref.id };
      }
      return { sets, gatherings };
    });
  }
  const st = useLibrary.getState();
  for (const id of ids) if (st.sets[id]) void saveItem(id, true);
  for (const id of ids) if (st.gatherings[id]) void saveSet(id, true);
}

function activeWorkspaceRecord(): WorkspaceOut | null {
  return workspaceById(useLibrary.getState().activeWorkspace);
}

function activeRef(): WorkspaceRef | null {
  const ws = activeWorkspaceRecord();
  return ws ? { id: ws.id, kind: ws.kind } : null;
}

function activeId(): string | null {
  return activeWorkspaceRecord()?.id ?? null;
}

let settingsTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSettings: Record<string, unknown> = {};
let pendingSettingsWs: string | null = null;
const settingsSaving = new Map<string, number>();

function settingsKey(ws: WorkspaceOut) {
  return ws.kind === "personal" ? "personal" : ws.id;
}

async function sendSettings(ws: string, patch: Record<string, unknown>) {
  settingsSaving.set(ws, (settingsSaving.get(ws) ?? 0) + 1);
  let saved = false;
  try {
    await signInChecked();
    if (signedIn()) saved = await patchWorkspaceSettings(ws === "personal" ? null : ws, patch);
  } finally {
    settingsSaving.set(ws, (settingsSaving.get(ws) ?? 1) - 1);
  }
  const active = activeWorkspaceRecord();
  if (saved && active && settingsKey(active) === ws) adoptWorkspaceLook(active);
}

function queueSettingsSave(patch: Record<string, unknown>) {
  settingsEpoch += 1;
  if (!maybeSignedIn()) return;
  const ws = useLibrary.getState().activeWorkspace;
  if (pendingSettingsWs !== null && pendingSettingsWs !== ws) flushSettings();
  pendingSettingsWs = ws;
  pendingSettings = { ...pendingSettings, ...patch };
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = setTimeout(flushSettings, 500);
}

function flushSettings() {
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = null;
  const ws = pendingSettingsWs;
  const patch = pendingSettings;
  pendingSettings = {};
  pendingSettingsWs = null;
  if (ws === null || !Object.keys(patch).length) return;
  void sendSettings(ws, patch);
}

function mirror(key: string, stored: string, message: unknown) {
  try {
    localStorage.setItem(key, stored);
    new BroadcastChannel(key).postMessage(message);
  } catch {}
}
function applySongTemplate(t: SetTemplate) {
  mirror(TEMPLATE_KEY, JSON.stringify(t), t);
}
function applyScriptureTemplate(t: SetTemplate) {
  mirror(SCRIPTURE_TEMPLATE_KEY, JSON.stringify(t), t);
}
function applyFadeMs(ms: number) {
  mirror(FADE_KEY, String(ms), ms);
}
function applyBackground(next: Background) {
  writeLocalBackground(next);
  try {
    new BroadcastChannel(BACKGROUND_KEY).postMessage(next);
  } catch {}
}

function lookKey(): string {
  return activeWorkspaceRecord()?.id ?? useLibrary.getState().activeWorkspace;
}

function adoptWorkspaceLook(ws: WorkspaceOut) {
  if (settingsTimer || Object.keys(pendingSettings).length) return;
  if (settingsSaving.get(settingsKey(ws))) return;
  const st = useLibrary.getState();
  const v = ws.settings ?? {};
  const look = lookOf(
    v,
    readDeviceLook(ws.id),
    ws.kind === "personal" ? readDeviceLook("personal") : {},
  );
  writeDeviceLook(ws.id, look);
  const patch: Partial<LibraryState> = {};
  if (!sameBackground(look.background, st.background)) {
    patch.background = look.background;
    applyBackground(look.background);
  }
  if (!sameTemplate(look.songTemplate, st.songTemplate)) {
    patch.songTemplate = look.songTemplate;
    applySongTemplate(look.songTemplate);
  }
  if (!sameTemplate(look.scriptureTemplate, st.scriptureTemplate)) {
    patch.scriptureTemplate = look.scriptureTemplate;
    applyScriptureTemplate(look.scriptureTemplate);
  }
  if (look.fadeMs !== st.fadeMs) {
    patch.fadeMs = look.fadeMs;
    applyFadeMs(look.fadeMs);
  }
  const settings = workspaceSettingsFromJson(v);
  if (JSON.stringify(settings) !== JSON.stringify(st.workspaceSettings)) {
    patch.workspaceSettings = settings;
    if (ws.kind === "personal") writeLocalPersonalSettings(settings);
  }
  if (Object.keys(patch).length) useLibrary.setState(patch);
}

function byCreatedDesc<T extends { createdAt: number }>(rec: Record<string, T>) {
  return Object.keys(rec).sort((a, b) => (rec[b].createdAt ?? 0) - (rec[a].createdAt ?? 0));
}

function entriesFor(gid: string): EntryIn[] {
  const g = useLibrary.getState().gatherings[gid];
  if (!g) return [];
  const pool = new Map<string, string[]>();
  const sec = useGatheringSections.getState();
  const hidden = sec.hidden[gid] ?? {};
  const arranged = sec.arranged[gid] ?? {};
  for (const [itemId, entryId] of setMeta.get(gid)?.entryPairs ?? []) {
    const list = pool.get(itemId) ?? [];
    list.push(entryId);
    pool.set(itemId, list);
  }
  return g.setIds.map((itemId) => {
    const id = pool.get(itemId)?.shift();
    return {
      ...(id ? { id } : {}),
      item_id: itemId,
      hidden_sections: hidden[itemId]?.length ? hidden[itemId] : null,
      arrangement: arranged[itemId]?.length ? arranged[itemId] : null,
    };
  });
}

export const useRemoteRevisions = create<{ rev: Record<string, number> }>(() => ({ rev: {} }));

function bumpRevision(ids: string[]) {
  if (!ids.length) return;
  useRemoteRevisions.setState((s) => {
    const rev = { ...s.rev };
    for (const id of ids) rev[id] = (rev[id] ?? 0) + 1;
    return { rev };
  });
}

function adoptItem(item: ItemOut, fromElsewhere = false) {
  const ws = workspaceById(item.workspace_id);
  if (!ws || ws.id !== activeId()) return;
  itemVersions.set(item.id, item.version);
  if (fromElsewhere) bumpRevision([item.id]);
  markKnown(item.id);
  const next = itemToSet(item, { id: ws.id, kind: ws.kind });
  useLibrary.setState((s) => ({
    sets: { ...s.sets, [item.id]: next },
    order: s.order.includes(item.id) ? s.order : byCreatedDesc({ ...s.sets, [item.id]: next }),
  }));
}

function adoptSet(out: SetOut) {
  const ws = workspaceById(out.workspace_id);
  if (!ws || ws.id !== activeId()) return;
  rememberSet(out);
  const g = setToGathering(out, { id: ws.id, kind: ws.kind });
  const { hidden, arranged } = sectionsOf(out);
  useGatheringSections.getState().hydrate(out.id, hidden, arranged);
  useLibrary.setState((s) => {
    const gatherings = { ...s.gatherings, [out.id]: g };
    return {
      gatherings,
      gatheringOrder: s.gatheringOrder.includes(out.id)
        ? s.gatheringOrder
        : byCreatedDesc(gatherings),
    };
  });
}

function withFreshLinks(local: PhytoSet, item: ItemOut, ref: WorkspaceRef): PhytoSet {
  const slides = itemToSet(item, ref).slides;
  return JSON.stringify(slides) === JSON.stringify(local.slides) ? local : { ...local, slides };
}

function applyRemote(
  ref: WorkspaceRef,
  items: ItemOut[],
  sets: SetOut[],
  full: boolean,
  mark: number,
): void {
  const st = useLibrary.getState();
  const nextSets: Record<string, PhytoSet> = full ? {} : { ...st.sets };
  if (full) {
    for (const [id, s] of Object.entries(st.sets)) {
      if (
        itemQueue.pending(id) ||
        savedSince(id, mark) ||
        (homes.get(id) === ref.id && !itemVersions.has(id))
      ) {
        nextSets[id] = s;
      }
    }
  }
  const changedElsewhere: string[] = [];
  for (const item of items) {
    if (itemQueue.pending(item.id)) continue;
    if (removedSince(item.id, mark)) {
      delete nextSets[item.id];
      continue;
    }
    if (item.deleted_at) {
      delete nextSets[item.id];
      itemVersions.delete(item.id);
      continue;
    }
    if (savedSince(item.id, mark) && st.sets[item.id]) continue;
    const known = itemVersions.get(item.id);
    if (known === item.version && st.sets[item.id]) {
      nextSets[item.id] = full ? withFreshLinks(st.sets[item.id], item, ref) : st.sets[item.id];
      continue;
    }
    if (known !== undefined && st.sets[item.id]) changedElsewhere.push(item.id);
    itemVersions.set(item.id, item.version);
    markKnown(item.id);
    nextSets[item.id] = itemToSet(item, ref);
  }
  const nextGatherings: Record<string, Gathering> = {};
  for (const [id, g] of Object.entries(st.gatherings)) {
    if (
      setQueue.pending(id) ||
      savedSince(id, mark) ||
      (homes.get(id) === ref.id && !setMeta.has(id))
    ) {
      nextGatherings[id] = g;
    }
  }
  const sec = useGatheringSections.getState();
  for (const s of sets) {
    if (setQueue.pending(s.id) || removedSince(s.id, mark)) continue;
    if (savedSince(s.id, mark) && st.gatherings[s.id]) continue;
    rememberSet(s);
    nextGatherings[s.id] = setToGathering(s, ref);
    const { hidden, arranged } = sectionsOf(s);
    const same =
      JSON.stringify(sec.hidden[s.id] ?? {}) === JSON.stringify(hidden) &&
      JSON.stringify(sec.arranged[s.id] ?? {}) === JSON.stringify(arranged) &&
      sec.loaded[s.id];
    if (!same) sec.hydrate(s.id, hidden, arranged);
  }
  useLibrary.setState({
    sets: nextSets,
    order: byCreatedDesc(nextSets),
    gatherings: nextGatherings,
    gatheringOrder: byCreatedDesc(nextGatherings),
    libraryLoaded: true,
  });
  bumpRevision(changedElsewhere);
}

function newestStamp(items: ItemOut[], prev?: string): string | undefined {
  let best = prev;
  for (const i of items) if (!best || i.updated_at > best) best = i.updated_at;
  return best;
}

async function fetchWorkspace(full: boolean): Promise<void> {
  const ref = activeRef();
  if (!ref) return;
  const wsKey = ref.id;
  if (Date.now() - (lastFull.get(wsKey) ?? 0) > MEDIA_LINK_REFRESH_MS) full = true;
  const since = full ? undefined : lastSince.get(wsKey);
  claimAwaiting(ref);
  const mark = saveMark();
  const [items, sets] = await Promise.all([listItems(ref.id, since), listSets(ref.id)]);
  if (activeId() !== wsKey) return;
  lastSince.set(wsKey, newestStamp(items, since) ?? new Date(0).toISOString());
  applyRemote(ref, items, sets, full || !since, mark);
  if (!since) lastFull.set(wsKey, Date.now());
  loadedWorkspaces.add(wsKey);
}

installSaveHooks({
  currentItem: (id) => useLibrary.getState().sets[id],
  adoptItem,
  currentSet: (id) => useLibrary.getState().gatherings[id],
  adoptSet,
  entriesFor,
  workspaceOf: (id) => homes.get(id) ?? activeId(),
  onStatus: (b) => useSyncStatusStore.getState().setStatus(b ? "syncing" : "synced"),
});
onIdle(() => useSyncStatusStore.getState().setStatus("synced"));

export const useLibrary = create<LibraryState>()((set, get) => ({
  sets: {},
  order: [],
  gatherings: {},
  gatheringOrder: [],
  libraryLoaded: false,
  activeWorkspace: typeof window !== "undefined" ? readActiveWorkspace() : "personal",
  activeWorkspaceName: typeof window !== "undefined" ? readActiveWorkspaceName() : "",
  groups: [],
  workspaceSettings:
    typeof window !== "undefined" ? readLocalPersonalSettings() : DEFAULT_WORKSPACE_SETTINGS,
  songTemplate: typeof window !== "undefined" ? readSongTemplate() : { ...DEFAULT_SONG_TEMPLATE },
  scriptureTemplate:
    typeof window !== "undefined" ? readScriptureTemplate() : { ...DEFAULT_SCRIPTURE_TEMPLATE },
  background:
    typeof window !== "undefined" ? readLocalBackground(readSongTemplate()) : readLocalBackground(),
  fadeMs: typeof window !== "undefined" ? readFadeMs() : 0,

  loadFromDb: async () => {
    if (!signedIn()) {
      set({ libraryLoaded: true });
      return;
    }
    const me = await loadMe();
    if (!me) return;
    set({ groups: groupsOf(me) });
    const active = get().activeWorkspace;
    if (active !== "personal" && !workspaceById(active, me)) {
      await get().setActiveWorkspace("personal");
      return;
    }
    const ws = activeWorkspaceRecord();
    if (ws) adoptWorkspaceLook(ws);
    try {
      await fetchWorkspace(true);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't load your library", "error");
    }
  },

  refreshLibrary: async () => {
    if (!signedIn()) return;
    const me = await loadMe();
    if (!me) return;
    set({ groups: groupsOf(me) });
    const ws = activeWorkspaceRecord();
    if (!ws) {
      if (get().activeWorkspace !== "personal") await get().setActiveWorkspace("personal");
      return;
    }
    adoptWorkspaceLook(ws);
    await fetchWorkspace(!loadedWorkspaces.has(ws.id)).catch(() => {});
  },

  refreshWorkspace: async () => {
    if (!signedIn()) return;
    const ws = activeWorkspaceRecord();
    if (!ws || !loadedWorkspaces.has(ws.id)) return get().refreshLibrary();
    await fetchWorkspace(false).catch(() => {});
  },

  resetLibrary: () => {
    resetLibraryApi();
    homes.clear();
    awaitingWorkspace.clear();
    lastSince.clear();
    lastFull.clear();
    loadedWorkspaces.clear();
    clearMe();
    set({
      sets: {},
      order: [],
      gatherings: {},
      gatheringOrder: [],
      groups: [],
      libraryLoaded: true,
    });
  },

  setActiveWorkspace: async (ws) => {
    flushSettings();
    const name = ws === "personal" ? "" : (get().groups.find((g) => g.id === ws)?.name ?? "");
    try {
      localStorage.setItem(WORKSPACE_KEY, ws);
      localStorage.setItem(WORKSPACE_NAME_KEY, name);
    } catch {}
    set((s) => ({
      activeWorkspace: ws,
      activeWorkspaceName: name,
      sets: onlyAwaiting(s.sets),
      order: s.order.filter((id) => awaitingWorkspace.has(id)),
      gatherings: onlyAwaiting(s.gatherings),
      gatheringOrder: s.gatheringOrder.filter((id) => awaitingWorkspace.has(id)),
    }));
    if (!signedIn()) return;
    const record = activeWorkspaceRecord();
    if (record) adoptWorkspaceLook(record);
    loadedWorkspaces.delete(record?.id ?? "");
    try {
      await fetchWorkspace(true);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't load this workspace", "error");
    }
  },

  refreshWorkspaceSettings: async () => {
    const epoch = settingsEpoch;
    const me = await loadMe();
    if (!me || epoch !== settingsEpoch) return;
    const ws = activeWorkspaceRecord();
    if (ws) adoptWorkspaceLook(ws);
  },

  updateWorkspaceSettings: async (patch) => {
    const ws = get().activeWorkspace;
    const personal = ws === "personal";
    const before = get().workspaceSettings;
    const next = { ...before, ...patch };
    settingsEpoch += 1;
    set({ workspaceSettings: next });
    if (personal) writeLocalPersonalSettings(next);
    if (!signedIn()) return personal;
    const ok = await patchWorkspaceSettings(personal ? null : ws, patch);
    if (!ok && get().activeWorkspace === ws) {
      set({ workspaceSettings: before });
      if (personal) writeLocalPersonalSettings(before);
    }
    return ok;
  },

  loadGroups: async () => {
    const me = await loadMe();
    if (!me) return;
    const groups = groupsOf(me);
    set({ groups });
    const activeWs = get().activeWorkspace;
    if (activeWs !== "personal") {
      const name = groups.find((g) => g.id === activeWs)?.name;
      if (name && name !== get().activeWorkspaceName) {
        set({ activeWorkspaceName: name });
        try {
          localStorage.setItem(WORKSPACE_NAME_KEY, name);
        } catch {}
      }
      if (!groups.some((g) => g.id === activeWs)) await get().setActiveWorkspace("personal");
    }
  },

  copySetsToWorkspace: async (setIds, workspaceId) => {
    let copied = 0;
    for (const id of setIds) {
      await itemQueue.settle(id);
      try {
        await post(`/items/${id}/copy`, { workspace_id: workspaceId });
        copied += 1;
      } catch (e) {
        notify(e instanceof Error ? e.message : "Couldn't copy an item", "error");
      }
    }
    if (workspaceId === activeId()) await fetchWorkspace(false).catch(() => {});
    return copied;
  },

  shareSetsToGroup: async (setIds, groupId) => {
    const n = await get().copySetsToWorkspace(setIds, groupId);
    const name = get().groups.find((g) => g.id === groupId)?.name ?? "the group";
    if (n) notify(n === 1 ? `Copied to ${name}` : `Copied ${n} items to ${name}`);
  },

  unshareSetFromGroup: async (setId, groupId) => {
    if (activeId() === groupId) get().deleteSet(setId);
  },

  shareCatalogueToGroup: async (groupId) => {
    const personal = personalWorkspace();
    if (!personal) return;
    const items = await listItems(personal.id);
    await get().copySetsToWorkspace(
      items.map((i) => i.id),
      groupId,
    );
  },

  leaveGroupById: async (groupId) => {
    const ok = await leaveGroup(groupId);
    if (ok) await get()._afterLeaveOrDeleteGroup(groupId, "leave");
    return ok;
  },

  deleteGroupById: async (groupId) => {
    const ok = await deleteGroup(groupId);
    if (ok) await get()._afterLeaveOrDeleteGroup(groupId, "delete");
    return ok;
  },

  _afterLeaveOrDeleteGroup: async (groupId) => {
    loadedWorkspaces.delete(groupId);
    lastSince.delete(groupId);
    await get().loadGroups();
    if (get().activeWorkspace === groupId) await get().setActiveWorkspace("personal");
  },

  migrateInlineImages: async () => {
    if (imageMigrationRunning || !signedIn()) return;
    imageMigrationRunning = true;
    try {
      const pending = Object.values(get().sets)
        .filter((s) => hasInlineImages(s.slides))
        .map((s) => s.id);
      for (const id of pending) {
        if (!signedIn()) break;
        const current = get().sets[id];
        if (!current || !hasInlineImages(current.slides)) continue;
        const { slides, moved } = await migrateSetImagesToR2(current.slides);
        if (moved > 0) get().updateSet(id, { slides });
      }
    } finally {
      imageMigrationRunning = false;
    }
  },

  setSongTemplate: (patch) => {
    const next = { ...get().songTemplate, ...patch };
    set({ songTemplate: next });
    applySongTemplate(next);
    writeDeviceLook(lookKey(), { songTemplate: next });
    queueSettingsSave({ songTemplate: next });
  },

  setScriptureTemplate: (patch) => {
    const next = { ...get().scriptureTemplate, ...patch };
    set({ scriptureTemplate: next });
    applyScriptureTemplate(next);
    writeDeviceLook(lookKey(), { scriptureTemplate: next });
    queueSettingsSave({ scriptureTemplate: next });
  },

  refreshSlideSettings: async () => {
    const ws = activeWorkspaceRecord();
    if (ws) adoptWorkspaceLook(ws);
  },

  setBackground: (patch) => {
    const next = parseBackground({ ...get().background, ...patch }) ?? get().background;
    set({ background: next });
    applyBackground(next);
    writeDeviceLook(lookKey(), { background: next });
    queueSettingsSave({ background: next });
  },

  refreshBackground: async () => {
    const ws = activeWorkspaceRecord();
    if (ws) adoptWorkspaceLook(ws);
  },

  setFadeMs: (ms) => {
    set({ fadeMs: ms });
    applyFadeMs(ms);
    writeDeviceLook(lookKey(), { fadeMs: ms });
    queueSettingsSave({ fadeMs: ms });
  },

  createSet: (newSet) => {
    const id = uid();
    const now = Date.now();
    const ref = activeRef();
    const record: PhytoSet = {
      ...newSet,
      addedById: undefined,
      addedBy: undefined,
      id,
      createdAt: now,
      updatedAt: now,
      group_id: ref?.kind === "group" ? ref.id : null,
      groupIds: ref?.kind === "group" ? [ref.id] : undefined,
    };
    rememberHome(id, ref);
    set((s) => ({
      sets: { ...s.sets, [id]: record },
      order: [id, ...s.order],
    }));
    void saveItem(id, true);
    return id;
  },

  updateSet: (id, patch) =>
    set((s) => {
      const d = s.sets[id];
      if (!d) return s;
      const updated = { ...d, ...patch, updatedAt: Date.now() };
      void saveItem(id);
      if (patch.slides) {
        const live = useLive.getState();
        if (live.setId === id && !patch.slides.find((sl) => sl.id === live.slideId)) {
          const oldIdx = d.slides.findIndex((sl) => sl.id === live.slideId);
          const newSlide = patch.slides[Math.min(Math.max(oldIdx, 0), patch.slides.length - 1)];
          if (newSlide) useLive.getState().setLive({ slideId: newSlide.id });
        }
      }
      return { sets: { ...s.sets, [id]: updated } };
    }),

  deleteSet: (id) => {
    void get().deleteSets([id]);
  },

  deleteSets: async (ids) => {
    if (ids.length === 0) return;
    const removed = new Set(ids);
    set((s) => {
      const rest = { ...s.sets };
      for (const id of removed) delete rest[id];
      const gatherings = { ...s.gatherings };
      for (const [gid, g] of Object.entries(gatherings)) {
        if (g.setIds.some((x) => removed.has(x))) {
          gatherings[gid] = { ...g, setIds: g.setIds.filter((x) => !removed.has(x)) };
        }
      }
      return { sets: rest, order: s.order.filter((x) => !removed.has(x)), gatherings };
    });
    const results = await Promise.allSettled(ids.map((id) => removeItem(id)));
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed) {
      notify("Some items couldn't be deleted. Try again.", "error");
      await fetchWorkspace(true).catch(() => {});
    }
  },

  addSlide: (setId, slide) => {
    const id = uid();
    set((s) => {
      const d = s.sets[setId];
      if (!d) return s;
      const updated = { ...d, slides: [...d.slides, { ...slide, id }], updatedAt: Date.now() };
      void saveItem(setId);
      return { sets: { ...s.sets, [setId]: updated } };
    });
    return id;
  },

  updateSlide: (setId, slideId, patch) =>
    set((s) => {
      const d = s.sets[setId];
      if (!d) return s;
      const updated = {
        ...d,
        slides: d.slides.map((sl) => (sl.id === slideId ? { ...sl, ...patch } : sl)),
        updatedAt: Date.now(),
      };
      void saveItem(setId);
      return { sets: { ...s.sets, [setId]: updated } };
    }),

  removeSlide: (setId, slideId) =>
    set((s) => {
      const d = s.sets[setId];
      if (!d) return s;
      const removed = d.slides.find((sl) => sl.id === slideId);
      const updated = {
        ...d,
        slides: keepFirstSection(
          d.slides.filter((sl) => sl.id !== slideId),
          removed?.sectionBefore,
        ),
        updatedAt: Date.now(),
      };
      void saveItem(setId);
      if (removed) purgeUploadedMedia([removed], homes.get(setId) ?? activeId());
      return { sets: { ...s.sets, [setId]: updated } };
    }),

  reorderSlides: (setId, ids, drop) =>
    set((s) => {
      const d = s.sets[setId];
      if (!d) return s;
      const map = new Map(d.slides.map((sl) => [sl.id, sl]));
      const next = ids.map((i) => map.get(i)!).filter(Boolean);
      const slides = moveSlideKeepingSections(
        d.slides,
        next,
        drop?.movedId ?? movedSlideId(d.slides, next),
        drop?.joinAfterId,
      );
      const updated = { ...d, slides, updatedAt: Date.now() };
      void saveItem(setId);
      return { sets: { ...s.sets, [setId]: updated } };
    }),

  createGathering: (name) => {
    const id = uid();
    const now = Date.now();
    const ref = activeRef();
    const record: Gathering = {
      id,
      name,
      setIds: [],
      share_token: "",
      is_live: false,
      live_started_at: null,
      createdAt: now,
      updatedAt: now,
      group_id: ref?.kind === "group" ? ref.id : undefined,
    };
    rememberHome(id, ref);
    useGatheringSections.getState().markLoaded(id);
    set((s) => ({
      gatherings: { ...s.gatherings, [id]: record },
      gatheringOrder: [id, ...s.gatheringOrder],
    }));
    void saveSet(id, true);
    return id;
  },

  renameGathering: (id, name) =>
    set((s) => {
      const p = s.gatherings[id];
      if (!p) return s;
      void saveSet(id);
      return { gatherings: { ...s.gatherings, [id]: { ...p, name, updatedAt: Date.now() } } };
    }),

  deleteGathering: (id) => {
    set((s) => {
      const { [id]: _gone, ...rest } = s.gatherings;
      return { gatherings: rest, gatheringOrder: s.gatheringOrder.filter((x) => x !== id) };
    });
    removeSet(id).catch(() => {
      notify("Couldn't delete the set. Try again.", "error");
      void fetchWorkspace(true).catch(() => {});
    });
  },

  addSetToGathering: (gatheringId, setId) =>
    set((s) => {
      const p = s.gatherings[gatheringId];
      if (!p) return s;
      void saveSet(gatheringId);
      return {
        gatherings: {
          ...s.gatherings,
          [gatheringId]: { ...p, setIds: [...p.setIds, setId], updatedAt: Date.now() },
        },
      };
    }),

  removeSetFromGathering: (gatheringId, setIdOrIndex) =>
    set((s) => {
      const p = s.gatherings[gatheringId];
      if (!p) return s;
      let setIds: string[];
      if (typeof setIdOrIndex === "number") {
        setIds = p.setIds.filter((_, i) => i !== setIdOrIndex);
      } else {
        const idx = p.setIds.indexOf(setIdOrIndex);
        if (idx === -1) return s;
        setIds = p.setIds.filter((_, i) => i !== idx);
      }
      void saveSet(gatheringId);
      return {
        gatherings: { ...s.gatherings, [gatheringId]: { ...p, setIds, updatedAt: Date.now() } },
      };
    }),

  reorderGatheringSets: (gatheringId, setIds) =>
    set((s) => {
      const p = s.gatherings[gatheringId];
      if (!p) return s;
      void saveSet(gatheringId);
      return {
        gatherings: { ...s.gatherings, [gatheringId]: { ...p, setIds, updatedAt: Date.now() } },
      };
    }),

  goLive: async (gatheringId) => {
    const target = get().gatherings[gatheringId];
    if (!target || !signedIn()) return;
    const others = Object.values(get().gatherings).filter(
      (g) => g.id !== gatheringId && isLiveNow(g),
    );
    for (const g of others) await get().endSession(g.id);
    let live;
    try {
      live = await startLive(gatheringId);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't go live", "error");
      throw e;
    }
    hapticRhythm("goLive");
    get().markLive(gatheringId, live);
  },

  markLive: (gatheringId, live) => {
    const meta = setMeta.get(gatheringId);
    if (meta) {
      meta.live = live
        ? {
            id: live.id,
            screen_code: live.screen_code,
            screen_url: live.screen_url,
            join_url: live.join_url,
            started_at: live.started_at,
            operator_id: live.operator_id,
          }
        : null;
    }
    const startedAt = live ? Date.parse(live.started_at) : null;
    set((s) => {
      const g = s.gatherings[gatheringId];
      if (!g || (g.is_live === !!live && g.live_started_at === startedAt)) return s;
      return {
        gatherings: {
          ...s.gatherings,
          [gatheringId]: { ...g, is_live: !!live, live_started_at: startedAt },
        },
      };
    });
  },

  endSession: async (gatheringId) => {
    const meta = setMeta.get(gatheringId);
    const liveId = meta?.live?.id;
    if (liveId) {
      try {
        await endLive(liveId);
      } catch (e) {
        notify(e instanceof Error ? e.message : "Couldn't end the session", "error");
        throw e;
      }
      if (meta) meta.live = null;
    }
    set((s) => {
      const g = s.gatherings[gatheringId];
      if (!g) return s;
      return {
        gatherings: {
          ...s.gatherings,
          [gatheringId]: { ...g, is_live: false, live_started_at: null },
        },
      };
    });
  },

  pushHiddenSections: async (gatheringId, hiddenBySet) => {
    if (!signedIn()) return;
    useGatheringSections.setState((s) => ({
      hidden: { ...s.hidden, [gatheringId]: { ...hiddenBySet } },
    }));
    await saveSet(gatheringId);
  },

  pushArrangements: async (gatheringId, bySet) => {
    if (!signedIn()) return;
    useGatheringSections.setState((s) => ({
      arranged: { ...s.arranged, [gatheringId]: { ...bySet } },
    }));
    await saveSet(gatheringId);
  },

  refreshLiveState: async () => {
    if (!signedIn()) return;
    const ref = activeRef();
    if (!ref) return;
    try {
      const sets = await listSets(ref.id);
      if (activeId() !== ref.id) return;
      const st = get();
      const gatherings = { ...st.gatherings };
      let changed = false;
      for (const s of sets) {
        const g = gatherings[s.id];
        if (!g) continue;
        const meta = setMeta.get(s.id);
        if (meta) {
          meta.live = s.live;
          meta.link = s.link;
        }
        const isLive = !!s.live;
        const startedAt = s.live ? Date.parse(s.live.started_at) : null;
        const token = s.link?.code ?? "";
        if (g.is_live !== isLive || g.live_started_at !== startedAt || g.share_token !== token) {
          gatherings[s.id] = {
            ...g,
            is_live: isLive,
            live_started_at: startedAt,
            share_token: token,
          };
          changed = true;
        }
      }
      if (changed) set({ gatherings });
    } catch {}
  },

  nullLocalLiveState: async () => {
    set((s) => {
      const updated = { ...s.gatherings };
      for (const id of Object.keys(updated)) {
        updated[id] = { ...updated[id], is_live: null, live_started_at: null };
      }
      return { gatherings: updated };
    });
  },
}));

export function liveSessionOf(gatheringId: string) {
  return setMeta.get(gatheringId)?.live ?? null;
}

export function setLinkOf(gatheringId: string) {
  return setMeta.get(gatheringId)?.link ?? null;
}

export function isSaving() {
  return saving();
}

// Per-gathering section state for the presenter: the eye's hidden sections and
// the song arrangements, each keyed gathering id → set id → section keys. Keyed
// by gathering because the same set can sit in several gatherings with a
// different setup in each. Backed by sessionStorage so it survives leaving the
// presenter (home, set editor) and a gathering opened before in this tab shows
// its own state at once; the gathering's saved copy (Supabase) then replaces
// it. The two are kept apart, so switching Arrangements off brings the eye's
// hides back untouched.
const GATHERING_SECTIONS_KEY = "gathering-sections-v1";

type BySet = Record<string, string[]>;
type ByGathering = Record<string, BySet>;

function readGatheringSections(): { hidden: ByGathering; arranged: ByGathering } {
  const empty = { hidden: {}, arranged: {} };
  if (typeof window === "undefined") return empty;
  try {
    const raw = sessionStorage.getItem(GATHERING_SECTIONS_KEY);
    if (raw) return { ...empty, ...JSON.parse(raw) };
  } catch {}
  return empty;
}

function writeGatheringSections(hidden: ByGathering, arranged: ByGathering) {
  try {
    sessionStorage.setItem(GATHERING_SECTIONS_KEY, JSON.stringify({ hidden, arranged }));
  } catch {}
}

interface GatheringSectionsStore {
  hidden: ByGathering;
  arranged: ByGathering;
  /** Gatherings whose saved state has been read this page load (or can't be). */
  loaded: Record<string, true>;
  setHidden: (gatheringId: string, setId: string, keys: string[]) => void;
  setArrangement: (gatheringId: string, setId: string, keys: string[]) => void;
  /** Replace a gathering's state with its saved copy, and mark it loaded. */
  hydrate: (gatheringId: string, hidden: BySet, arranged: BySet) => void;
  markLoaded: (gatheringId: string) => void;
}
export const useGatheringSections = create<GatheringSectionsStore>((set) => ({
  ...readGatheringSections(),
  loaded: {},
  setHidden: (gid, setId, keys) =>
    set((s) => {
      const hidden = { ...s.hidden, [gid]: { ...s.hidden[gid], [setId]: keys } };
      writeGatheringSections(hidden, s.arranged);
      return { hidden };
    }),
  setArrangement: (gid, setId, keys) =>
    set((s) => {
      const arranged = { ...s.arranged, [gid]: { ...s.arranged[gid], [setId]: keys } };
      writeGatheringSections(s.hidden, arranged);
      return { arranged };
    }),
  hydrate: (gid, h, a) =>
    set((s) => {
      const hidden = { ...s.hidden, [gid]: h };
      const arranged = { ...s.arranged, [gid]: a };
      writeGatheringSections(hidden, arranged);
      return { hidden, arranged, loaded: { ...s.loaded, [gid]: true } };
    }),
  markLoaded: (gid) => set((s) => ({ loaded: { ...s.loaded, [gid]: true } })),
}));

/** True once a gathering's section state can be shown without first showing
 *  something else: it was read this page load, or this tab holds its own copy. */
export function gatheringSectionsReady(
  s: Pick<GatheringSectionsStore, "hidden" | "arranged" | "loaded">,
  gatheringId: string,
): boolean {
  return !!s.loaded[gatheringId] || gatheringId in s.hidden || gatheringId in s.arranged;
}

/** Load a gathering's saved hidden sections and arrangements (one read, so
 *  both land together) and replace its state in the presenter. Signed out,
 *  or on a failed read, the tab's own copy stands. */

export async function loadGatheringSections(gatheringId: string): Promise<void> {
  const store = useGatheringSections.getState();
  if (!signedIn() || setQueue.pending(gatheringId)) {
    store.markLoaded(gatheringId);
    return;
  }
  try {
    const { get: apiGet } = await import("@/api/client");
    const s = await apiGet<SetOut>(`/sets/${gatheringId}`);
    if (setQueue.pending(gatheringId)) return;
    rememberSet(s);
    const { hidden, arranged } = sectionsOf(s);
    store.hydrate(gatheringId, hidden, arranged);
  } catch {
    store.markLoaded(gatheringId);
  }
}

// Ephemeral, non-persisted preview of the song template while the editor is
// open. When non-null, slide views should render with this draft instead of
// the saved `songTemplate` so the user can see changes live.
interface SongTemplateDraftStore {
  draft: SetTemplate | null;
  setDraft: (d: SetTemplate | null) => void;
}
export const useSongTemplateDraft = create<SongTemplateDraftStore>((set) => ({
  draft: null,
  setDraft: (d) => set({ draft: d }),
}));

// Ephemeral draft for scripture template preview.
interface ScriptureTemplateDraftStore {
  draft: SetTemplate | null;
  setDraft: (d: SetTemplate | null) => void;
}
export const useScriptureTemplateDraft = create<ScriptureTemplateDraftStore>((set) => ({
  draft: null,
  setDraft: (d) => set({ draft: d }),
}));

// --- Live presentation state, synced across windows via BroadcastChannel ---

const CHANNEL = "stage-live-v2";
const STORAGE_KEY = "stage-live-v2";

export interface LiveStore extends LiveState {
  setLive: (patch: Partial<LiveState>) => void;
  /** `occ`: which appearance of the slide in an arranged song (default 0). */
  go: (setId: string, slideId: string, occ?: number) => void;
  clearLive: () => void;
  toggleBlackout: () => void;
  toggleClear: () => void;
  /** Start/stop playback of the current video slide (broadcast to /output). */
  setVideoPlaying: (play: boolean) => void;
  /** Restart the current video from the beginning and play. */
  restartVideo: () => void;
  /** Marked by the output window when the current video finishes. */
  videoFinished: () => void;
  /** Jump the live video to `seconds` (the playbar), keeping it playing or
   *  paused as it was. */
  seekVideo: (seconds: number) => void;
}

const DEFAULT_VIDEO_CMD = { action: "pause" as const, nonce: 0 };

/** True when the live video slide is (intended to be) playing. */
export function isVideoPlaying(live: Pick<LiveState, "videoCmd" | "videoEnded">): boolean {
  const a = live.videoCmd?.action;
  return !live.videoEnded && (a === "play" || a === "restart");
}

function defaultLive(): LiveState {
  return {
    setId: null,
    slideId: null,
    slideOcc: 0,
    blackout: false,
    clear: false,
    blackoutFadeMs: 0,
    videoCmd: DEFAULT_VIDEO_CMD,
    videoEnded: false,
  };
}

// Computes the videoCmd for a freshly-shown slide: autoplay video slides start
// playing, everything else resets to paused so a prior video stops.
function videoCmdForSlide(
  setId: string,
  slideId: string,
  prevNonce: number,
): LiveState["videoCmd"] {
  const slide = useLibrary.getState().sets[setId]?.slides.find((s) => s.id === slideId);
  const action = slide?.kind === "video" && slide.autoplay ? "play" : "pause";
  return { action, nonce: prevNonce + 1 };
}

// When the live slide last changed, so a presenter opened after a long break
// starts fresh (lib/live-stale.ts).
const CHANGED_AT_KEY = "stage-live-changed-at";

function readInitial(): LiveState {
  if (typeof window === "undefined") return defaultLive();
  try {
    const at = Number(localStorage.getItem(CHANGED_AT_KEY));
    if (liveIsStale(at > 0 ? at : null, Date.now())) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(defaultLive()));
      localStorage.removeItem(CHANGED_AT_KEY);
      return defaultLive();
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...defaultLive(), ...JSON.parse(raw) };
  } catch {}
  return defaultLive();
}

let bc: BroadcastChannel | null = null;
function getChannel() {
  if (typeof window === "undefined") return null;
  if (!bc) bc = new BroadcastChannel(CHANNEL);
  return bc;
}

export const useLive = create<LiveStore>((set, get) => ({
  ...readInitial(),
  setLive: (patch) => {
    const prev = get();
    set(patch);
    if (
      typeof window !== "undefined" &&
      (get().setId !== prev.setId || get().slideId !== prev.slideId)
    ) {
      try {
        localStorage.setItem(CHANGED_AT_KEY, String(Date.now()));
      } catch {}
    }
    const snapshot = liveSnapshot(get());
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      try {
        getChannel()?.postMessage(snapshot);
      } catch {}
    }
  },
  go: (setId, slideId, occ = 0) => {
    const videoCmd = videoCmdForSlide(setId, slideId, get().videoCmd?.nonce ?? 0);
    const slideOcc = occ;
    const refresh = refreshAfterGo(get(), setId, slideId, occ);
    if (get().blackout) {
      // Swap the slide silently under the blackout, then reveal with a fade.
      get().setLive({
        setId,
        slideId,
        slideOcc,
        clear: false,
        videoCmd,
        videoEnded: false,
        refresh,
      });
      if (typeof window !== "undefined") {
        setTimeout(() => get().setLive({ blackout: false, blackoutFadeMs: 500 }), 80);
      }
    } else {
      get().setLive({
        setId,
        slideId,
        slideOcc,
        blackout: false,
        clear: false,
        blackoutFadeMs: 0,
        videoCmd,
        videoEnded: false,
        refresh,
      });
    }
  },
  clearLive: () => {
    // Dissolve to black over 0.5s, then fully clear.
    get().setLive({ blackout: true, blackoutFadeMs: 500 });
    if (typeof window !== "undefined") {
      setTimeout(() => {
        get().setLive({
          setId: null,
          slideId: null,
          blackout: false,
          clear: false,
          blackoutFadeMs: 0,
        });
      }, 520);
    }
  },
  toggleBlackout: () => {
    const goingDark = !get().blackout;
    const patch: Partial<LiveState> = { blackout: goingDark, blackoutFadeMs: 500 };
    // Fading to black stops the current video and rewinds it to the start,
    // rather than leaving it playing behind the black cover.
    if (goingDark) {
      patch.videoCmd = { action: "stop", nonce: (get().videoCmd?.nonce ?? 0) + 1 };
      patch.videoEnded = false;
    }
    get().setLive(patch);
  },
  toggleClear: () => get().setLive({ clear: !get().clear }),
  setVideoPlaying: (play) =>
    get().setLive({
      videoCmd: { action: play ? "play" : "pause", nonce: (get().videoCmd?.nonce ?? 0) + 1 },
      videoEnded: false,
    }),
  restartVideo: () =>
    get().setLive({
      videoCmd: { action: "restart", nonce: (get().videoCmd?.nonce ?? 0) + 1 },
      videoEnded: false,
    }),
  seekVideo: (seconds) => {
    const cur = get().videoCmd;
    const action =
      cur?.action === "restart" ? "play" : cur?.action === "stop" ? "pause" : cur?.action;
    get().setLive({
      videoCmd: {
        action: action ?? "pause",
        nonce: (cur?.nonce ?? 0) + 1,
        seekTo: Math.max(0, seconds),
      },
      videoEnded: false,
    });
  },
  videoFinished: () =>
    get().setLive({
      videoCmd: { action: "pause", nonce: (get().videoCmd?.nonce ?? 0) + 1 },
      videoEnded: true,
    }),
}));

/** The live snapshot as it currently stands in this window. */
function liveSnapshot(s: LiveState): LiveState {
  return {
    setId: s.setId,
    slideId: s.slideId,
    slideOcc: s.slideOcc ?? 0,
    blackout: s.blackout,
    clear: s.clear,
    blackoutFadeMs: s.blackoutFadeMs,
    videoCmd: s.videoCmd,
    videoEnded: s.videoEnded,
    refresh: s.refresh,
  };
}

/** Adopt an incoming snapshot, ignoring one that says nothing new. The heartbeat
 *  below re-sends the same state on a timer, and without this every tick would
 *  re-render the output window for no reason. */
function adoptLive(next: LiveState) {
  if (JSON.stringify(liveSnapshot(useLive.getState())) === JSON.stringify(next)) return;
  useLive.setState(next);
}

/** Re-read live state from storage. `localStorage` is the durable copy, so this
 *  is how a window that missed a broadcast — because it was frozen, throttled,
 *  or opened late — catches up without waiting for the operator's next click. */
export function resyncLive() {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) adoptLive({ ...defaultLive(), ...JSON.parse(raw) });
  } catch {}
}

/**
 * Re-broadcast the live state on a timer, from whichever window is driving the
 * presentation.
 *
 * `setLive` already broadcasts on every change, so in a healthy pair of windows
 * this changes nothing. It exists for the output window that has stopped being
 * healthy: cast to a Chromecast, /output sits in a background tab, and Chrome
 * throttles then freezes tabs that have been backgrounded for a few minutes. A
 * broadcast that lands in that window may be delivered late or not at all, and
 * until the next one it holds the wrong slide. The heartbeat bounds that to one
 * interval instead of "until the operator changes something again".
 */
export function startLiveHeartbeat(intervalMs = 10000): () => void {
  if (typeof window === "undefined") return () => {};
  const timer = setInterval(() => {
    const snapshot = liveSnapshot(useLive.getState());
    // Nothing is live — no one is watching, so don't keep a timer's worth of
    // work going for it.
    if (!snapshot.setId && !snapshot.slideId) return;
    try {
      getChannel()?.postMessage(snapshot);
    } catch {}
  }, intervalMs);
  return () => clearInterval(timer);
}

// Subscribe to broadcast updates
if (typeof window !== "undefined") {
  const ch = getChannel();
  ch?.addEventListener("message", (e) => {
    adoptLive(e.data as LiveState);
  });
  // Coming back from hidden is the other half of the heartbeat: a tab that was
  // frozen wakes with whatever it last saw, and this corrects it immediately
  // rather than on the next tick.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) resyncLive();
  });
  window.addEventListener("pageshow", () => resyncLive());
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      try {
        adoptLive(JSON.parse(e.newValue));
      } catch {}
    }
    if (e.key === TEMPLATE_KEY && e.newValue) {
      try {
        useLibrary.setState({ songTemplate: JSON.parse(e.newValue) });
      } catch {}
    }
    if (e.key === SCRIPTURE_TEMPLATE_KEY && e.newValue) {
      try {
        useLibrary.setState({ scriptureTemplate: JSON.parse(e.newValue) });
      } catch {}
    }
    if (e.key === BACKGROUND_KEY && e.newValue) {
      try {
        const b = parseBackground(JSON.parse(e.newValue));
        if (b) useLibrary.setState({ background: b });
      } catch {}
    }
  });

  const bgc = new BroadcastChannel(BACKGROUND_KEY);
  bgc.addEventListener("message", (e) => {
    const b = parseBackground(e.data);
    if (b) useLibrary.setState({ background: b });
  });

  const tc = new BroadcastChannel(TEMPLATE_KEY);
  tc.addEventListener("message", (e) => {
    useLibrary.setState({ songTemplate: e.data });
  });

  const stc = new BroadcastChannel(SCRIPTURE_TEMPLATE_KEY);
  stc.addEventListener("message", (e) => {
    useLibrary.setState({ scriptureTemplate: e.data });
  });

  const ftc = new BroadcastChannel(FADE_KEY);
  ftc.addEventListener("message", (e) => {
    useLibrary.setState({ fadeMs: e.data });
  });
}
