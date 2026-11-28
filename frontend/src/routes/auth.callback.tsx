import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { getSignIn } from "@/adapters/signin";
import { APP_NAME } from "@/lib/appConfig";
import { safeNextPath } from "@/lib/session-lost";

export const Route = createFileRoute("/auth/callback")({
  head: () => ({
    meta: [{ title: APP_NAME }, { name: "robots", content: "noindex" }],
  }),
  component: AuthCallback,
});

function AuthCallback() {
  const navigate = useNavigate();
  const called = useRef(false);

  useEffect(() => {
    if (called.current) return;
    called.current = true;
    const next = safeNextPath(new URLSearchParams(window.location.search).get("next")) ?? "/";
    getSignIn()
      .then((a) => (a.completeRedirect ? a.completeRedirect() : a.current()))
      .then(() => navigate({ href: next, replace: true }))
      .catch((e: unknown) =>
        navigate({
          to: "/login",
          search: { error: e instanceof Error ? e.message : "Sign-in failed" },
          replace: true,
        }),
      );
  }, [navigate]);

  return null;
}
