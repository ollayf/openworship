import { useEffect, useRef, useState } from "react";
import { PHONE_UI } from "@/lib/phone-layout";
import { blockLinkHoldMenu } from "@/lib/link-hold";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useLocation,
  useNavigate,
  HeadContent,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import { APP_NAME } from "@/lib/appConfig";
import { hideAppSplash, isNativeApp, registerAppServiceWorker } from "@/lib/native-app";
import { clearMyProfile, loadMyProfile, needsWelcome, useProfile } from "@/lib/profile";
import { safeNextPath, useSessionLost, wasUserSignOut } from "@/lib/session-lost";
import { SignedOutDialog } from "@/components/SignedOutDialog";
import { Notices } from "@/components/Notices";
import { getSignIn } from "@/adapters/signin";
import { setUnauthorizedHandler } from "@/api/client";
import { isViewerPath } from "@/lib/share-origin";
import { useAuthStore } from "@/lib/authStore";
import { useLibrary } from "@/lib/store";
import { forgetDeletedAccount } from "@/lib/account";
import { notify } from "@/lib/notice";
import { startLiveReporting } from "@/lib/live-report";
import { readLocalPersonalSettings } from "@/lib/workspace-settings";
import { Button } from "@/components/ui/button";
import { useDialogKeyboard } from "@/hooks/use-dialog-keyboard";
import { LaunchReveal } from "@/components/LaunchReveal";
import { shouldPlayLaunch } from "@/lib/launch-reveal";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <p className="font-mono text-xs uppercase text-muted-foreground">404</p>
        <h1 className="mt-3 text-xl font-semibold tracking-tight text-foreground">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button asChild className="font-mono uppercase">
            <Link to="/">Go home</Link>
          </Button>
          <Button
            asChild
            className="pill font-mono uppercase border-[var(--brand-blue)] bg-[var(--brand-blue)] px-6 text-[var(--brand-white)] hover:bg-[var(--brand-blue)] hover:opacity-90"
          >
            <Link to="/feedback">Feedback</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <p className="font-mono text-xs uppercase text-muted-foreground">Error</p>
        <h1 className="mt-3 text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            className="font-mono uppercase"
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            Try again
          </Button>
          <Button asChild variant="outline" className="font-mono uppercase">
            <a href="/">Go home</a>
          </Button>
          <Button
            asChild
            className="pill font-mono uppercase border-[var(--brand-blue)] bg-[var(--brand-blue)] px-6 text-[var(--brand-white)] hover:bg-[var(--brand-blue)] hover:opacity-90"
          >
            <Link to="/feedback">Feedback</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({ meta: [{ title: APP_NAME }] }),
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

let loadedFor: string | null = null;

function startSignedIn(userId: string) {
  void loadMyProfile(userId);
  if (loadedFor === userId) return;
  loadedFor = userId;
  void useLibrary.getState().loadFromDb();
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { session, setSession } = useAuthStore();
  const migrateInlineImages = useLibrary((s) => s.migrateInlineImages);
  const [launch, setLaunch] = useState(false);
  const firstPathname = useRef(pathname);

  useEffect(() => {
    registerAppServiceWorker();
    const first = firstPathname.current;
    const tv =
      first === "/output" || first.startsWith("/screen/") || first.startsWith("/projection/");
    let storage: Storage | null = null;
    try {
      storage = window.sessionStorage;
    } catch {}
    if (!tv && shouldPlayLaunch(isNativeApp(), storage)) {
      setLaunch(true);
    } else {
      requestAnimationFrame(() => requestAnimationFrame(hideAppSplash));
    }
  }, []);
  useDialogKeyboard(PHONE_UI);
  useEffect(() => startLiveReporting(), []);
  useEffect(() => (PHONE_UI || isNativeApp() ? blockLinkHoldMenu() : undefined), []);

  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    let stopped = false;
    let lost = false;

    setUnauthorizedHandler(async (accountDeleted) => {
      if (lost) return false;
      if (accountDeleted) {
        const here = window.location.pathname;
        if (isViewerPath(here) || here === "/output") return false;
        lost = true;
        await forgetDeletedAccount();
        notify("This account was deleted.");
        navigate({ to: "/" });
        return false;
      }
      try {
        const adapter = await getSignIn();
        if (await adapter.renew()) {
          const s = await adapter.current();
          if (s) {
            setSession(s);
            return true;
          }
        }
        lost = true;
        await adapter.signOut();
      } catch {}
      return false;
    });

    getSignIn()
      .then(async (adapter) => {
        if (stopped) return;
        const s = await adapter.current();
        setSession(s);
        if (s) startSignedIn(s.user.id);
        else useLibrary.setState({ libraryLoaded: true });
        unsubscribe = adapter.onChange((event, next) => {
          const wasSignedIn = !!useAuthStore.getState().session;
          if (event === "SIGNED_OUT") {
            setSession(null);
            if (wasSignedIn && !wasUserSignOut(window.localStorage, Date.now())) {
              useSessionLost.getState().markLost();
            }
            loadedFor = null;
            useLibrary.getState().resetLibrary();
            useLibrary.setState({ workspaceSettings: readLocalPersonalSettings() });
            void useLibrary.getState().setActiveWorkspace("personal");
            clearMyProfile();
            return;
          }
          if (!next) return;
          setSession(next);
          if (event === "SIGNED_IN") {
            lost = false;
            useSessionLost.getState().clear();
            startSignedIn(next.user.id);
          }
        });
      })
      .catch(() => {
        setSession(null);
        useLibrary.setState({ libraryLoaded: true });
      });

    return () => {
      stopped = true;
      unsubscribe?.();
      setUnauthorizedHandler(null);
    };
  }, [setSession, navigate]);

  const profile = useProfile((st) => st.profile);
  useEffect(() => {
    if (!needsWelcome(pathname, !!session, profile)) return;
    const here = pathname + window.location.search;
    navigate({ to: "/welcome", search: here === "/" ? {} : { next: here }, replace: true });
  }, [session, profile, pathname, navigate]);

  useEffect(() => {
    if (session && pathname === "/login") {
      const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
      navigate({ href: next ?? "/" });
    }
  }, [session, pathname, navigate]);

  useEffect(() => {
    if (!session || isViewerPath(pathname)) return;
    let running = false;
    const tick = async () => {
      if (running) return;
      if (typeof document !== "undefined" && document.hidden) return;
      running = true;
      try {
        await useLibrary.getState().refreshLibrary();
        await useLibrary.getState().refreshLiveState();
      } catch {
      } finally {
        running = false;
      }
    };
    const interval = setInterval(() => tick(), 12000);
    const onFocus = () => tick();
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [session, pathname]);

  useEffect(() => {
    if (!session || isViewerPath(pathname)) return;
    const timer = setTimeout(() => migrateInlineImages(), 5000);
    return () => clearTimeout(timer);
  }, [session, pathname, migrateInlineImages]);

  return (
    <QueryClientProvider client={queryClient}>
      <HeadContent />
      <Outlet />
      {launch && <LaunchReveal onFirstFrame={hideAppSplash} onDone={() => setLaunch(false)} />}
      <SignedOutDialog />
      <Notices />
    </QueryClientProvider>
  );
}
