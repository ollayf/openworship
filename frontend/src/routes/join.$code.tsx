import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { InvitationPreview } from "@/api/types";
import { APP_NAME } from "@/lib/appConfig";
import { useAuthStore } from "@/lib/authStore";
import { useLibrary } from "@/lib/store";
import { acceptInvitation, previewInvitation } from "@/lib/workspaces";

export const Route = createFileRoute("/join/$code")({
  head: () => ({
    meta: [{ title: `Join a group | ${APP_NAME}` }, { name: "robots", content: "noindex" }],
  }),
  component: JoinPage,
});

function JoinPage() {
  const { code } = Route.useParams();
  const navigate = useNavigate();
  const session = useAuthStore((s) => s.session);
  const authLoading = useAuthStore((s) => s.isLoading);
  const [invite, setInvite] = useState<InvitationPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!session) return;
    let live = true;
    previewInvitation(code)
      .then((p) => live && setInvite(p))
      .catch(
        (e: unknown) =>
          live && setError(e instanceof Error ? e.message : "This invitation is no longer valid"),
      );
    return () => {
      live = false;
    };
  }, [code, session]);

  if (authLoading) return null;
  if (!session) return <Navigate to="/login" search={{ next: `/join/${code}` }} replace />;

  const open = async (workspaceId: string) => {
    await useLibrary.getState().loadGroups();
    await useLibrary.getState().setActiveWorkspace(workspaceId);
    navigate({ to: "/", replace: true });
  };

  const join = async () => {
    if (!invite) return;
    setJoining(true);
    setError(null);
    try {
      const done = await acceptInvitation(code);
      await open(done.workspace_id);
    } catch (e) {
      setJoining(false);
      setError(e instanceof Error ? e.message : "Couldn't join the group");
    }
  };

  const role = invite?.role === "admin" ? "an Admin" : "a Member";

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] pt-[calc(env(safe-area-inset-top,0px)+2rem)] text-foreground">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-normal leading-tight">
          {invite
            ? invite.already_member
              ? `You're in ${invite.workspace_name}`
              : `Join ${invite.workspace_name}`
            : error
              ? "Invitation not found"
              : "Opening invitation"}
        </h1>
        <p className="mt-4 text-base text-pretty">
          {invite
            ? invite.already_member
              ? "You're already a member of this group."
              : `You've been invited as ${role}. You'll see the group's sets and catalogue, and can edit and present them.`
            : (error ?? "")}
        </p>
        <div className="mt-8 flex gap-3">
          {invite && !invite.already_member && (
            <button
              type="button"
              onClick={join}
              disabled={joining}
              className="mono uppercase flex-1 rounded-full bg-foreground py-2 text-sm text-background transition hover:opacity-90 disabled:opacity-40"
            >
              {joining ? "Joining" : "Join"}
            </button>
          )}
          {invite?.already_member && (
            <button
              type="button"
              onClick={() => open(invite.workspace_id)}
              className="mono uppercase flex-1 rounded-full bg-foreground py-2 text-sm text-background transition hover:opacity-90"
            >
              Open group
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate({ to: "/", replace: true })}
            className="mono uppercase flex-1 rounded-full border border-foreground bg-transparent py-2 text-sm transition hover:bg-foreground hover:text-background"
          >
            {invite && !invite.already_member ? "Not now" : "Home"}
          </button>
        </div>
        {invite && error && (
          <p className="mono mt-4 text-[10px] uppercase tracking-wider text-[var(--brand-red)]">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
