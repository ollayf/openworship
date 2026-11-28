import {
  toLangCode,
  WORKSPACE_LANGS,
  workspaceLang,
  workspaceLangLabel,
  type LangCode,
} from "./langs";
export type SlugScope = { groupId: string | null };

export type WorkspaceSettings = {
  /** false: one language (`language`, the system language) and scriptures
   *  project the version in it. true: two languages (1st `language`, 2nd
   *  `language2`) and scriptures stack the version in each. */
  multiLanguage: boolean;
  /** The workspace's (system / 1st) language. */
  language: LangCode;
  /** The 2nd language; only meaningful while multiLanguage is on. */
  language2: LangCode | null;
  /** Songs in a gathering get arrangements (order, repeats) instead of the
   *  eye's section hiding. */
  arrangements: boolean;
};

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  multiLanguage: false,
  language: "en",
  language2: null,
  arrangements: false,
};

export function workspaceSettingsFromJson(
  json: Record<string, unknown> | null | undefined,
): WorkspaceSettings {
  const v = json ?? {};
  return distinctLanguages({
    multiLanguage: !!v.multiLanguage,
    language: readLang(v.language) ?? "en",
    language2: readLang(v.language2),
    arrangements: !!v.arrangements,
  });
}

/** "English / Japanese" (multi-language) or "English". */
export function workspaceLanguagesLabel(s: WorkspaceSettings): string {
  const codes = s.multiLanguage ? [s.language, s.language2] : [s.language];
  return codes
    .filter((c): c is LangCode => !!c)
    .map((c) => workspaceLangLabel(c))
    .join(" / ");
}

/** Another workspace language than `first`: the first in the list. */
export function otherWorkspaceLang(first: LangCode): LangCode {
  return WORKSPACE_LANGS.find((l) => l.code !== first)?.code ?? first;
}

/** The two languages are never the same: a 2nd equal to the 1st (settings
 *  saved when the Chinese scripts were separate, say) becomes another one. */
export function distinctLanguages(s: WorkspaceSettings): WorkspaceSettings {
  if (s.language2 !== null && s.language2 === s.language) {
    return { ...s, language2: otherWorkspaceLang(s.language) };
  }
  return s;
}

/** A stored language as a workspace language (an old code renamed), or null. */
function readLang(value: unknown): LangCode | null {
  const code = toLangCode(value);
  return code ? workspaceLang(code) : null;
}

// --- Signed-out (device) copy of the PERSONAL workspace's settings ---
// The app works without an account, so the personal workspace's preferences
// live on the device too. When signed in, the account row is authoritative
// and is mirrored here; a choice made signed out is carried up to the account
// the first time it has no row of its own.
const LOCAL_KEY = "workspace-settings-personal-v1";

export function readLocalPersonalSettings(): WorkspaceSettings {
  if (typeof window === "undefined") return DEFAULT_WORKSPACE_SETTINGS;
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return DEFAULT_WORKSPACE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSettings>;
    return distinctLanguages({
      multiLanguage: !!parsed.multiLanguage,
      language: readLang(parsed.language) ?? "en",
      language2: readLang(parsed.language2),
      arrangements: !!parsed.arrangements,
    });
  } catch {
    return DEFAULT_WORKSPACE_SETTINGS;
  }
}

export function writeLocalPersonalSettings(settings: WorkspaceSettings): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(settings));
  } catch {
    // ignore: private mode / blocked storage
  }
}

export type FetchedWorkspaceSettings = {
  settings: WorkspaceSettings;
  exists: boolean;
};

export async function fetchWorkspaceSettings(
  scope: SlugScope,
): Promise<FetchedWorkspaceSettings | null> {
  const { workspaceRecord } = await import("./workspaces");
  const ws = await workspaceRecord(scope.groupId);
  if (!ws) return null;
  return { settings: workspaceSettingsFromJson(ws.settings), exists: true };
}

export async function saveWorkspaceSettings(
  scope: SlugScope,
  patch: Partial<WorkspaceSettings>,
): Promise<boolean> {
  const { patchWorkspaceSettings } = await import("./workspaces");
  return patchWorkspaceSettings(scope.groupId, { ...patch });
}
