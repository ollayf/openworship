import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { isNativeApp } from "@/lib/native-app";
import { APP_NAME } from "@/lib/appConfig";
import { useAuthStore } from "@/lib/authStore";
import { safeNextPath } from "@/lib/session-lost";
import { saveProfile, suggestDisplayName, useProfile } from "@/lib/profile";

const NAME_MAX = 80;

export const Route = createFileRoute("/welcome")({
  validateSearch: (search: Record<string, unknown>): { next?: string; change?: boolean } => {
    const next = safeNextPath(search.next);
    return {
      ...(next ? { next } : {}),
      ...(search.change === true || search.change === "1" || search.change === 1
        ? { change: true }
        : {}),
    };
  },
  head: () => ({
    meta: [{ title: `Your name | ${APP_NAME}` }, { name: "robots", content: "noindex" }],
  }),
  component: WelcomePage,
});

function WelcomePage() {
  const { next, change } = Route.useSearch();
  const navigate = useNavigate();
  const session = useAuthStore((s) => s.session);
  const authLoading = useAuthStore((s) => s.isLoading);
  const profile = useProfile((s) => s.profile);
  const existing = profile && profile !== "error" ? profile : null;
  const done = () => navigate({ href: next ?? "/", replace: true });
  const firstRun = useRef(false);
  const toIntro = () => navigate({ to: "/", search: { intro: true, first: true }, replace: true });

  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !session) navigate({ to: "/", replace: true });
  }, [authLoading, session, navigate]);

  useEffect(() => {
    if (existing && !change && !firstRun.current) done();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing, change]);

  useEffect(() => {
    if (!session) return;
    setName((v) => v || existing?.display_name || suggestDisplayName(session.user));
  }, [session, existing]);

  const trimmed = name.trim();
  const unchanged = !!existing && existing.display_name === trimmed;
  const canSave = !!session && trimmed.length > 0 && !saving;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !canSave) return;
    if (unchanged) return done();
    setError(null);
    setSaving(true);
    firstRun.current =
      !existing && !change && (!next || next.split("?")[0] === "/") && isNativeApp();
    const result = await saveProfile({
      user_id: session.user.id,
      handle: trimmed,
      display_name: trimmed,
    });
    setSaving(false);
    if (result.ok) return firstRun.current ? toIntro() : done();
    firstRun.current = false;
    setError("Couldn't save. Please try again.");
  };

  const hint = error ?? (touched && !trimmed ? "Enter your name" : "");

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] pt-[calc(env(safe-area-inset-top,0px)+2rem)] text-foreground">
      <form onSubmit={submit} className="w-full max-w-sm">
        <h1 className="text-2xl font-normal leading-tight">
          {change ? "Change your name" : "What should we call you?"}
        </h1>
        <p className="mt-4 text-base">
          The people in your groups see it next to the changes you make.
        </p>
        <label className="mt-8 flex items-center rounded-full border border-foreground px-4 py-2">
          <input
            autoComplete="name"
            maxLength={NAME_MAX}
            value={name}
            onChange={(e) => {
              setTouched(true);
              setName(e.target.value);
            }}
            disabled={saving}
            aria-label="Name"
            className="mono min-w-0 flex-1 bg-transparent text-base uppercase tracking-wider outline-none"
          />
        </label>
        <p
          className={`mono mt-2 h-4 px-4 text-[10px] uppercase tracking-wider ${
            error || (touched && !trimmed) ? "text-[var(--brand-red)]" : "text-foreground/60"
          }`}
        >
          {hint}
        </p>
        <div className="mt-8 flex gap-3">
          <button
            type="submit"
            disabled={!canSave}
            className="mono uppercase flex-1 rounded-full bg-foreground py-2 text-sm text-background transition hover:opacity-90 disabled:opacity-40"
          >
            {saving ? "Saving" : change ? "Save" : "Continue"}
          </button>
          {change && (
            <button
              type="button"
              onClick={done}
              className="mono uppercase flex-1 rounded-full border border-foreground py-2 text-sm"
            >
              Cancel
            </button>
          )}
        </div>
      </form>
    </main>
  );
}
