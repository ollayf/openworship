import { ApiError, del, get, patch, post } from "@/api/client";
import type { InvitationOut, InvitationPreview, MemberOut, MeOut, WorkspaceOut } from "@/api/types";
import { create } from "zustand";
import { notify } from "./notice";

export type MyGroup = { id: string; name: string; role: "admin" | "member"; owner_id: string };

export type GroupMember = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member";
  owner: boolean;
  pending: boolean;
  isMe: boolean;
  userId: string | null;
};

type WorkspacesState = {
  me: MeOut | null;
  loaded: boolean;
};

export const useWorkspaces = create<WorkspacesState>(() => ({ me: null, loaded: false }));

let inflight: Promise<MeOut | null> | null = null;

export function loadMe(): Promise<MeOut | null> {
  inflight ??= get<MeOut>("/me")
    .then((me) => {
      useWorkspaces.setState({ me, loaded: true });
      return me;
    })
    .catch(() => null)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function clearMe() {
  useWorkspaces.setState({ me: null, loaded: false });
}

export function personalWorkspace(me = useWorkspaces.getState().me): WorkspaceOut | null {
  return me?.workspaces.find((w) => w.kind === "personal") ?? null;
}

export function workspaceById(id: string | null, me = useWorkspaces.getState().me) {
  if (!me) return null;
  if (id === null || id === "personal") return personalWorkspace(me);
  return me.workspaces.find((w) => w.id === id) ?? null;
}

export async function workspaceRecord(groupId: string | null): Promise<WorkspaceOut | null> {
  const known = workspaceById(groupId);
  if (known) return known;
  return workspaceById(groupId, await loadMe());
}

export function groupsOf(me: MeOut | null): MyGroup[] {
  return (me?.workspaces ?? [])
    .filter((w) => w.kind === "group")
    .map((w) => ({
      id: w.id,
      name: w.name,
      role: w.role === "member" ? "member" : "admin",
      owner_id: w.owner_id ?? "",
    }));
}

function replaceWorkspace(ws: WorkspaceOut) {
  const me = useWorkspaces.getState().me;
  if (!me) return;
  const workspaces = me.workspaces.some((w) => w.id === ws.id)
    ? me.workspaces.map((w) => (w.id === ws.id ? ws : w))
    : [...me.workspaces, ws];
  useWorkspaces.setState({ me: { ...me, workspaces } });
}

export async function patchWorkspaceSettings(
  groupId: string | null,
  settings: Record<string, unknown>,
): Promise<boolean> {
  const ws = await workspaceRecord(groupId);
  if (!ws) return false;
  try {
    replaceWorkspace(await patch<WorkspaceOut>(`/workspaces/${ws.id}/settings`, { settings }));
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) notify(e.message, "error");
    return false;
  }
}

export async function fetchMyGroups(): Promise<MyGroup[] | null> {
  const me = await loadMe();
  return me ? groupsOf(me) : null;
}

export async function createGroup(name: string, id?: string): Promise<string | null> {
  try {
    const ws = await post<WorkspaceOut>("/workspaces", { name, id });
    replaceWorkspace(ws);
    return ws.id;
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't create the group", "error");
    return null;
  }
}

export async function renameGroup(groupId: string, name: string): Promise<void> {
  try {
    replaceWorkspace(await patch<WorkspaceOut>(`/workspaces/${groupId}`, { name }));
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't rename the group", "error");
  }
}

export async function deleteGroup(groupId: string): Promise<boolean> {
  try {
    await del(`/workspaces/${groupId}`);
    await loadMe();
    return true;
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't delete the group", "error");
    return false;
  }
}

export async function leaveGroup(groupId: string): Promise<boolean> {
  const me = useWorkspaces.getState().me ?? (await loadMe());
  if (!me) return false;
  try {
    await del(`/workspaces/${groupId}/members/${me.user.id}`);
    await loadMe();
    return true;
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't leave the group", "error");
    return false;
  }
}

function toMember(m: MemberOut): GroupMember {
  return {
    id: m.user_id,
    email: m.email,
    name: m.display_name,
    role: m.role === "member" ? "member" : "admin",
    owner: m.role === "owner",
    pending: false,
    isMe: m.user_id === useWorkspaces.getState().me?.user.id,
    userId: m.user_id,
  };
}

export async function fetchGroupMembers(groupId: string): Promise<GroupMember[]> {
  try {
    return (await get<MemberOut[]>(`/workspaces/${groupId}/members`)).map(toMember);
  } catch {
    return [];
  }
}

export async function setMemberRole(
  groupId: string,
  userId: string,
  role: "admin" | "member",
): Promise<GroupMember[] | null> {
  try {
    return (await patch<MemberOut[]>(`/workspaces/${groupId}/members/${userId}`, { role })).map(
      toMember,
    );
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't change the role", "error");
    return null;
  }
}

export async function removeGroupMember(groupId: string, userId: string): Promise<boolean> {
  try {
    await del(`/workspaces/${groupId}/members/${userId}`);
    return true;
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't remove the member", "error");
    return false;
  }
}

export async function transferGroup(groupId: string, userId: string): Promise<boolean> {
  try {
    await post(`/workspaces/${groupId}/transfer`, { user_id: userId });
    await loadMe();
    return true;
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't hand the group over", "error");
    return false;
  }
}

export async function createInvitation(
  groupId: string,
  role: "admin" | "member" = "member",
): Promise<InvitationOut | null> {
  try {
    return await post<InvitationOut>(`/workspaces/${groupId}/invitations`, { role });
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't create the invitation", "error");
    return null;
  }
}

export async function listInvitations(groupId: string): Promise<InvitationOut[]> {
  try {
    return await get<InvitationOut[]>(`/workspaces/${groupId}/invitations`);
  } catch {
    return [];
  }
}

export async function revokeInvitation(groupId: string, id: string): Promise<void> {
  try {
    await del(`/workspaces/${groupId}/invitations/${id}`);
  } catch (e) {
    notify(e instanceof Error ? e.message : "Couldn't revoke the invitation", "error");
  }
}

export const previewInvitation = (code: string) =>
  get<InvitationPreview>(`/invitations/${encodeURIComponent(code)}`);

export async function acceptInvitation(code: string): Promise<InvitationPreview> {
  const out = await post<InvitationPreview>(`/invitations/${encodeURIComponent(code)}/accept`);
  await loadMe();
  return out;
}
