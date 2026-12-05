import { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useAuthStore } from "@/lib/authStore";
import { useLibrary } from "@/lib/store";
import { WorkspaceSettingsRows } from "@/components/WorkspaceSettingsRows";
import {
  createInvitation,
  fetchGroupMembers,
  listInvitations,
  removeGroupMember,
  renameGroup,
  revokeInvitation,
  setMemberRole,
  transferGroup,
  type GroupMember,
  type MyGroup,
} from "@/lib/workspaces";
import type { InvitationOut } from "@/api/types";
import { RecentlyDeletedDialog } from "@/components/RecentlyDeletedDialog";
import { AgentAccessDialog } from "@/components/AgentAccessDialog";
import { usePhoneLayout } from "@/hooks/use-phone-layout";

type Pending =
  | { kind: "remove"; member: GroupMember }
  | { kind: "transfer"; member: GroupMember }
  | { kind: "leave" }
  | { kind: "delete" };

export function GroupPanelDialog({
  open,
  onOpenChange,
  group,
  onChanged,
  mode = "manage",
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: MyGroup;
  onChanged?: () => void;
  onDeleted?: () => void;
  mode?: "manage" | "invite";
}) {
  const session = useAuthStore((s) => s.session);
  const loadGroups = useLibrary((s) => s.loadGroups);
  const leaveGroupById = useLibrary((s) => s.leaveGroupById);
  const deleteGroupById = useLibrary((s) => s.deleteGroupById);
  const isOwner = !!session && group.owner_id === session.user.id;
  const isAdmin = isOwner || group.role === "admin";
  const isInvite = mode === "invite";

  const [members, setMembers] = useState<GroupMember[]>([]);
  const [invites, setInvites] = useState<InvitationOut[]>([]);
  const [name, setName] = useState(group.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [nameDone, setNameDone] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [showAgents, setShowAgents] = useState(false);
  const phone = usePhoneLayout() === true;

  const refresh = async () => {
    setMembers(await fetchGroupMembers(group.id));
    if (isAdmin) setInvites(await listInvitations(group.id));
  };

  useEffect(() => {
    if (!open) return;
    setName(group.name);
    setError(null);
    setDone(null);
    setPending(null);
    setNameDone(false);
    setLinkCopied(false);
    setInvites([]);
    void fetchGroupMembers(group.id).then(setMembers);
    if (isAdmin) void listInvitations(group.id).then(setInvites);
  }, [open, group.id, group.name, isAdmin]);

  const copy = (inv: InvitationOut) => {
    navigator.clipboard
      ?.writeText(inv.url)
      .then(() => setLinkCopied(true))
      .catch(() => setLinkCopied(false));
    setCopied(inv.id);
    setTimeout(() => setCopied((c) => (c === inv.id ? null : c)), 2000);
  };

  const invite = async (role: "member" | "admin") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const inv = await createInvitation(group.id, role);
    setBusy(false);
    if (!inv) return setError("Could not create a link. Try again.");
    setInvites((prev) => [inv, ...prev]);
    copy(inv);
  };

  const revoke = async (inv: InvitationOut) => {
    await revokeInvitation(group.id, inv.id);
    setInvites((prev) => prev.filter((i) => i.id !== inv.id));
  };

  const changeRole = async (m: GroupMember, role: "admin" | "member") => {
    if (!m.userId) return;
    const next = await setMemberRole(group.id, m.userId, role);
    if (next) setMembers(next);
  };

  const confirmPending = async () => {
    const p = pending;
    if (!p) return;
    setError(null);
    if (p.kind === "remove" && p.member.userId) {
      const ok = await removeGroupMember(group.id, p.member.userId);
      setPending(null);
      if (!ok) return setError("Could not remove. Try again.");
      setDone(`Removed ${p.member.email}.`);
      await refresh();
      onChanged?.();
    } else if (p.kind === "transfer" && p.member.userId) {
      const ok = await transferGroup(group.id, p.member.userId);
      setPending(null);
      if (!ok) return setError("Could not hand over the group. Try again.");
      setDone(`${p.member.email} now owns the group.`);
      await loadGroups();
      await refresh();
      onChanged?.();
    } else if (p.kind === "leave") {
      const ok = await leaveGroupById(group.id);
      if (!ok) return setError("Could not leave. Try again.");
      onChanged?.();
      onOpenChange(false);
      onDeleted?.();
    } else if (p.kind === "delete") {
      const ok = await deleteGroupById(group.id);
      if (!ok) return setError("Could not delete. Try again.");
      onChanged?.();
      onOpenChange(false);
      onDeleted?.();
    }
  };

  const saveName = async () => {
    const n = name.trim();
    if (!n || n === group.name) return;
    await renameGroup(group.id, n);
    await loadGroups();
    setNameDone(true);
    onChanged?.();
  };

  const pendingText = (p: Pending) =>
    p.kind === "remove"
      ? `Remove ${p.member.email} from the group? The group's items and sets stay in the group.`
      : p.kind === "transfer"
        ? `Hand the group to ${p.member.email}? They become its Owner and you become an Admin.`
        : p.kind === "delete"
          ? "Delete this group for everyone? Its items and sets are deleted with it."
          : "Leave this group? Its items and sets stay with the group.";

  const pendingLabel = (p: Pending) =>
    p.kind === "remove"
      ? "Remove"
      : p.kind === "transfer"
        ? "Hand over"
        : p.kind === "delete"
          ? "Delete"
          : "Leave";

  const pill =
    "mono shrink-0 rounded-full border border-foreground px-3 py-1 text-[10px] uppercase tracking-wider transition hover:bg-foreground hover:text-background";

  const confirmBox = pending && (
    <div className="mt-4 rounded-2xl border border-foreground/20 p-4">
      <p className="mono text-xs uppercase leading-relaxed tracking-wider text-foreground">
        {pendingText(pending)}
      </p>
      <div className="mt-4 flex gap-3">
        <button
          type="button"
          onClick={confirmPending}
          className={`mono uppercase flex-1 rounded-full py-2 text-sm transition hover:opacity-90 ${
            pending.kind === "transfer"
              ? "bg-foreground text-background"
              : "bg-[var(--brand-red)] text-[var(--brand-white)]"
          }`}
        >
          {pendingLabel(pending)}
        </button>
        <button
          type="button"
          onClick={() => setPending(null)}
          className="mono uppercase flex-1 rounded-full border border-foreground bg-transparent py-2 text-sm transition hover:bg-foreground hover:text-background"
        >
          Cancel
        </button>
      </div>
    </div>
  );

  const memberPending = pending && (pending.kind === "remove" || pending.kind === "transfer");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="grid-cols-[minmax(0,1fr)] gap-0 rounded-3xl p-8"
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogTitle className="text-2xl font-normal leading-tight">
          {isInvite ? "Invite people" : isAdmin ? "Manage group" : group.name}
        </DialogTitle>

        {isAdmin && !isInvite && (
          <div className="mt-6">
            <div className="mono mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">
              Name
            </div>
            <div className="flex items-center gap-2">
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameDone(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveName();
                }}
                className="mono flex-1 rounded-full border border-foreground bg-background px-4 py-2 text-sm outline-none"
              />
              <button
                type="button"
                onClick={saveName}
                disabled={!name.trim() || name.trim() === group.name}
                className="mono uppercase rounded-full bg-foreground px-4 py-2 text-xs tracking-wider text-background transition hover:opacity-90 disabled:opacity-40"
              >
                Rename
              </button>
            </div>
            {nameDone && (
              <p className="mono mt-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                Group renamed.
              </p>
            )}
          </div>
        )}

        {isAdmin && !isInvite && (
          <div className="mt-6 border-b border-foreground/15 pb-4">
            <WorkspaceSettingsRows />
          </div>
        )}

        {isAdmin && (
          <>
            <div className="mono mb-2 mt-6 text-[10px] uppercase tracking-wider text-muted-foreground">
              Invite
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => invite("member")}
                disabled={busy}
                className="mono uppercase flex-1 rounded-full bg-foreground py-2 text-xs tracking-wider text-background transition hover:opacity-90 disabled:opacity-40"
              >
                Create invite link
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => invite("admin")}
                  disabled={busy}
                  className="mono uppercase rounded-full border border-foreground px-4 py-2 text-xs tracking-wider transition hover:bg-foreground hover:text-background disabled:opacity-40"
                >
                  Admin link
                </button>
              )}
            </div>
            <p className="mono mt-2 text-[10px] uppercase leading-relaxed tracking-wider text-muted-foreground">
              Send the link to the person you want to invite. It works once, for 14 days.
            </p>
            {linkCopied && (
              <p
                role="status"
                className="mono mt-2 text-[10px] uppercase tracking-wider text-muted-foreground"
              >
                Link copied. Paste it to the person you want to invite.
              </p>
            )}
            {invites.length > 0 && (
              <ul className="mt-3 space-y-2">
                {invites.map((inv) => (
                  <li key={inv.id} className="flex items-center gap-2">
                    <span className="mono flex-1 truncate text-sm uppercase">
                      {inv.role === "admin" ? "Admin" : "Member"} link
                    </span>
                    <button
                      type="button"
                      onClick={() => copy(inv)}
                      title="Copy link"
                      aria-label="Copy link"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground hover:text-background"
                    >
                      {copied === inv.id ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => revoke(inv)}
                      title="Revoke link"
                      aria-label="Revoke link"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-[var(--brand-red)] hover:text-[var(--brand-white)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        <div className="mono mb-2 mt-6 text-[10px] uppercase tracking-wider text-muted-foreground">
          Members
        </div>
        <ul className="space-y-2">
          {members.map((m) => {
            const canManage = isAdmin && !m.isMe && !m.owner && (isOwner || m.role === "member");
            return (
              <li key={m.id} className="flex items-center gap-2">
                <span className="mono flex-1 truncate text-sm uppercase">{m.email}</span>
                <span className="mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  {m.owner ? "Owner" : m.role === "admin" ? "Admin" : "Member"}
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => changeRole(m, m.role === "admin" ? "member" : "admin")}
                    className={pill}
                  >
                    {m.role === "admin" ? "Make member" : "Make admin"}
                  </button>
                )}
                {isOwner && !m.isMe && (
                  <button
                    type="button"
                    onClick={() => setPending({ kind: "transfer", member: m })}
                    className={pill}
                  >
                    Hand over
                  </button>
                )}
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setPending({ kind: "remove", member: m })}
                    title="Remove from group"
                    aria-label="Remove from group"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-[var(--brand-red)] hover:text-[var(--brand-white)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        {memberPending && confirmBox}

        {error && (
          <p className="mono mt-2 text-[10px] uppercase tracking-wider text-[var(--brand-red)]">
            {error}
          </p>
        )}
        {done && (
          <p className="mono mt-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            {done}
          </p>
        )}

        {!isInvite && (
          <div className="mt-6 flex min-h-11 items-center justify-between gap-4">
            <div className="mono text-xs uppercase tracking-wider">Recently deleted</div>
            <button
              type="button"
              onClick={() => setShowDeleted(true)}
              className="mono text-xs uppercase tracking-wider underline-offset-2 hover:underline"
            >
              View
            </button>
          </div>
        )}

        {isAdmin && !isInvite && !phone && (
          <div className="flex min-h-11 items-center justify-between gap-4">
            <div className="mono text-xs uppercase tracking-wider">Agent access</div>
            <button
              type="button"
              onClick={() => setShowAgents(true)}
              className="mono text-xs uppercase tracking-wider underline-offset-2 hover:underline"
            >
              Manage
            </button>
          </div>
        )}

        {!isInvite && (
          <div className="mt-8">
            {pending && !memberPending ? (
              confirmBox
            ) : (
              <button
                type="button"
                onClick={() => setPending(isOwner ? { kind: "delete" } : { kind: "leave" })}
                className="mono uppercase w-full rounded-full bg-[var(--brand-red)] py-2 text-sm tracking-wider text-[var(--brand-white)] transition hover:opacity-90"
              >
                {isOwner ? "Delete group" : "Leave group"}
              </button>
            )}
          </div>
        )}
      </DialogContent>
      <RecentlyDeletedDialog
        open={showDeleted}
        onOpenChange={setShowDeleted}
        workspaceId={group.id}
      />
      {isAdmin && (
        <AgentAccessDialog
          open={showAgents}
          onOpenChange={setShowAgents}
          startWorkspaceId={group.id}
        />
      )}
    </Dialog>
  );
}
