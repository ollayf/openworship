import { del, get } from "@/api/client";
import type { UsageOut } from "@/api/types";
import { signOut } from "./auth";
import { noteUserSignOut } from "./session-lost";
import { flushPushes, useLibrary } from "./store";
import { loadMe, personalWorkspace } from "./workspaces";

export type StorageUsage = { used: number; quota: number };

export async function fetchStorageUsage(): Promise<StorageUsage | null> {
  const ws = personalWorkspace() ?? personalWorkspace(await loadMe());
  if (!ws) return null;
  try {
    const u = await get<UsageOut>(`/workspaces/${ws.id}/media/usage`);
    return { used: u.used, quota: u.quota };
  } catch {
    return null;
  }
}

export async function deleteAccount(_confirmText: string): Promise<string | null> {
  await flushPushes();
  try {
    await del("/me");
  } catch (e) {
    return e instanceof Error ? e.message : "Could not delete the account.";
  }
  await forgetDeletedAccount();
  return null;
}

export async function forgetDeletedAccount(): Promise<void> {
  await signOut();
  try {
    localStorage.clear();
    noteUserSignOut(localStorage, Date.now());
  } catch {}
  useLibrary.getState().resetLibrary();
}

export function clearLibrary(): Promise<unknown> {
  useLibrary.getState().resetLibrary();
  return Promise.resolve();
}

export async function signOutAndClearDevice(): Promise<void> {
  await flushPushes();
  await signOut();
  useLibrary.getState().resetLibrary();
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(0, Math.round(n / 1024))} KB`;
  const mb = n / (1024 * 1024);
  return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}
