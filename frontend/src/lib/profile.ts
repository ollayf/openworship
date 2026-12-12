import { create } from "zustand";
import { patch } from "@/api/client";
import type { MeOut } from "@/api/types";
import type { SessionUser } from "@/adapters/signin/types";
import { HANDLE_MAX, HANDLE_MIN, normalizeHandle } from "./handle";
import { loadMe, useWorkspaces } from "./workspaces";

type User = SessionUser;

export interface Profile {
  user_id: string;
  handle: string;
  display_name: string;
}

/** undefined: not loaded; null: no username yet; "error": couldn't tell
 *  (never treated as "none", or a network blip would ask again). */
export type ProfileState = Profile | null | undefined | "error";

export const useProfile = create<{ profile: ProfileState; userId: string | null }>(() => ({
  profile: undefined,
  userId: null,
}));

function profileOf(me: MeOut | null): Profile | null {
  if (!me) return null;
  const name = me.user.display_name.trim();
  return name ? { user_id: me.user.id, handle: name, display_name: name } : null;
}

export async function fetchMyProfile(_userId: string): Promise<Profile | null | "error"> {
  const me = await loadMe();
  return me ? profileOf(me) : "error";
}

export async function loadMyProfile(userId: string): Promise<void> {
  const prev = useProfile.getState();
  const keep =
    prev.userId === userId && prev.profile && prev.profile !== "error" ? prev.profile : undefined;
  useProfile.setState({ userId, profile: keep });
  const profile = await fetchMyProfile(userId);
  if (useProfile.getState().userId !== userId) return;
  if (profile === "error" && keep) return;
  useProfile.setState({ profile });
  if (profile && profile !== "error") writeCachedHandle(userId, profile.handle);
}

useWorkspaces.subscribe((st) => {
  const { userId } = useProfile.getState();
  if (!st.me || !userId || st.me.user.id !== userId) return;
  const profile = profileOf(st.me);
  const cur = useProfile.getState().profile;
  if (JSON.stringify(cur) !== JSON.stringify(profile)) useProfile.setState({ profile });
});

export function clearMyProfile(): void {
  useProfile.setState({ userId: null, profile: undefined });
  writeCachedHandle(null, null);
}

/** The last username this device saw for the signed-in account
 *  (localStorage), so it shows at once on the next launch, before (or
 *  without) the network answer. */
export const HANDLE_CACHE_KEY = "phyto-my-handle";

type CachedHandle = { userId: string; handle: string };

function readCachedHandle(): CachedHandle | null {
  if (typeof window === "undefined") return null;
  try {
    const v = JSON.parse(window.localStorage.getItem(HANDLE_CACHE_KEY) ?? "null");
    return v && typeof v.userId === "string" && typeof v.handle === "string" ? v : null;
  } catch {
    return null;
  }
}

function writeCachedHandle(userId: string | null, handle: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (userId && handle) {
      window.localStorage.setItem(HANDLE_CACHE_KEY, JSON.stringify({ userId, handle }));
    } else window.localStorage.removeItem(HANDLE_CACHE_KEY);
  } catch {
    // Private mode: the username still shows once it has loaded.
  }
}

/** The username to show for the signed-in account: the loaded one, else the
 *  one this device saw last for the same account, else null (show nothing,
 *  never the email). */
export function myHandleFrom(
  profile: ProfileState,
  userId: string | null,
  cached: CachedHandle | null,
): string | null {
  if (profile && profile !== "error") return profile.handle;
  if (profile === null || !userId) return null;
  return cached && cached.userId === userId ? cached.handle : null;
}

/** The signed-in account's username for display (see `myHandleFrom`). */
export function useMyHandle(): string | null {
  const profile = useProfile((s) => s.profile);
  const userId = useProfile((s) => s.userId);
  return myHandleFrom(profile, userId, readCachedHandle());
}

export async function isHandleAvailable(_handle: string): Promise<boolean | "error"> {
  return true;
}

export type SaveProfileResult =
  { ok: true; profile: Profile } | { ok: false; reason: "taken" | "error" };

export async function saveProfile(profile: Profile): Promise<SaveProfileResult> {
  try {
    const me = await patch<MeOut>("/me", { display_name: profile.display_name });
    useWorkspaces.setState({ me, loaded: true });
    const saved = profileOf(me);
    if (!saved) return { ok: false, reason: "error" };
    useProfile.setState({ userId: me.user.id, profile: saved });
    writeCachedHandle(me.user.id, saved.handle);
    return { ok: true, profile: saved };
  } catch {
    return { ok: false, reason: "error" };
  }
}

/** Where Sign in with Apple leaves the name it gives once (localStorage). */
export const APPLE_NAME_KEY = "phyto-apple-name";

/** The account's name: Google's, else the one Apple gave at sign-in. */
export function suggestDisplayName(
  user: Pick<User, "user_metadata">,
  appleName: string | null = null,
): string {
  const meta = user.user_metadata ?? {};
  const name = meta.full_name ?? meta.name ?? appleName;
  return typeof name === "string" ? name.trim().slice(0, 60) : "";
}

function cleanHandle(raw: string): string {
  const h = normalizeHandle(raw)
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, HANDLE_MAX);
  return h.length >= HANDLE_MIN ? h : "";
}

/** A starting username: from the name when there is one, else the email's
 *  first part. Apple's Hide My Email addresses are random, so never those. */
export function suggestHandle(email: string | undefined, name = ""): string {
  const fromName = cleanHandle(name.replace(/\s+/g, ""));
  if (fromName) return fromName;
  if (!email || /@privaterelay\.appleid\.com$/i.test(email)) return "";
  return cleanHandle(email.split("@")[0] ?? "");
}

/** Pages that never ask for a username: signing in, legal pages, and pages
 *  that only show someone else's slides. */
export function welcomeExempt(pathname: string): boolean {
  if (
    [
      "/welcome",
      "/auth/callback",
      "/join",
      "/login",
      "/legal",
      "/terms",
      "/privacy",
      "/output",
    ].includes(pathname)
  )
    return true;
  return (
    pathname.startsWith("/g/") ||
    pathname.startsWith("/screen/") ||
    pathname.startsWith("/projection/") ||
    pathname.startsWith("/sheet/") ||
    pathname.startsWith("/follow/") ||
    pathname.startsWith("/join/")
  );
}

/** Whether a signed-in account must choose a username before going on. */
export function needsWelcome(pathname: string, signedIn: boolean, profile: ProfileState): boolean {
  return signedIn && profile === null && !welcomeExempt(pathname);
}
