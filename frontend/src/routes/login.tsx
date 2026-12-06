import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { clientConfig } from "@/api/client";
import { getSignIn, type Provider } from "@/adapters/signin";
import { safeNextPath } from "@/lib/session-lost";
import { APP_NAME } from "@/lib/appConfig";
import { usePhoneLayout } from "@/hooks/use-phone-layout";
import { useNativeApp } from "@/hooks/use-native-app";
import { PHONE_UI } from "@/lib/phone-layout";
import { useIsSignedIn } from "@/lib/authStore";
import { useLibrary } from "@/lib/store";
import { SIGN_IN_LOSES_WORK, VISITOR_WARNING_CLASS } from "@/lib/account-notes";
import { PHONE_BTN_TEXT } from "@/lib/phone-buttons";
import { clearBackToLogin, markBackToLogin } from "@/hooks/use-back-home";

const PROVIDER_LABEL: Record<Provider, string> = {
  google: "Google",
  discord: "Discord",
  github: "GitHub",
};
import wordmark from "@/assets/wordmark.svg";
import loginBg from "@/assets/login-bg.jpg";
import { useImageReady } from "@/hooks/use-image-ready";

const LOGIN_BG = loginBg;
// The picture's average colour, shown until it has fully decoded.
const LOGIN_BG_FILL = "#407fa1";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { error?: string; next?: string } => {
    const next = safeNextPath(search.next);
    return {
      ...(typeof search.error === "string" ? { error: search.error } : {}),
      ...(next ? { next } : {}),
    };
  },
  head: () => ({
    meta: [{ title: `Sign In | ${APP_NAME}` }, { name: "robots", content: "noindex" }],
    links: [{ rel: "preload", as: "image", href: LOGIN_BG }],
  }),
  component: LoginPage,
});

function LoginPage() {
  const { error: callbackError, next } = Route.useSearch();
  const navigate = useNavigate();
  const native = useNativeApp();
  const nativeApp = native !== null;
  const signedIn = useIsSignedIn();
  const madeSomething = useLibrary(
    (s) => (s.order?.length ?? 0) + (s.gatheringOrder?.length ?? 0) > 0,
  );
  const visitorMadeWork = !signedIn && !nativeApp && madeSomething;
  const bgReady = useImageReady(LOGIN_BG);
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<"local" | "supabase" | null>(null);
  const [providers, setProviders] = useState<Provider[]>(["google", "discord", "github"]);
  const [people, setPeople] = useState<{ email: string; name: string }[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(callbackError ?? null);
  // Phone: button words in the big button size (Delete gathering's).
  const phone = usePhoneLayout() === true && PHONE_UI;
  // Phone: the Settings pills' small mono (Sign out, Delete Account).
  const btnText = phone ? PHONE_BTN_TEXT : "text-sm";
  // Sign in with Google / Apple: outlined pills on a phone (like Cancel),
  // filled on a computer.
  const ssoBtn = phone
    ? `border ${"border-white text-white"}`
    : "bg-white text-[var(--brand-blue)]";
  useEffect(() => clearBackToLogin(), []);
  useEffect(() => {
    let live = true;
    clientConfig()
      .then((cfg) => {
        if (!live) return;
        setMode(cfg.signin);
        setProviders(
          (["google", "discord", "github"] as const).filter((p) => cfg.providers.includes(p)),
        );
        if (cfg.signin === "local") {
          fetch("/api/dev/people")
            .then((r) => (r.ok ? r.json() : []))
            .then((list) => live && setPeople(list))
            .catch(() => {});
        }
      })
      .catch(() => live && setError("Can't reach the server. Check your connection."));
    return () => {
      live = false;
    };
  }, []);

  const provider = async (p: Provider) => {
    setError(null);
    setSubmitting(true);
    try {
      await (await getSignIn()).signInWithProvider(p, next);
    } catch (e) {
      setSubmitting(false);
      setError(e instanceof Error ? e.message : "Sign-in failed");
    }
  };

  const testSignIn = async (address: string, name?: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const a = await getSignIn();
      if (!a.signInAsTestPerson) throw new Error("Test sign-in is off on this server");
      await a.signInAsTestPerson(address.trim(), name);
      navigate({ href: next ?? "/" });
    } catch (e) {
      setSubmitting(false);
      setError(e instanceof Error ? e.message : "Sign-in failed");
    }
  };

  const filled = `mono uppercase ${btnText} w-full rounded-full px-6 py-3 transition hover:opacity-90 disabled:opacity-50 ${"bg-white text-[var(--brand-blue)]"}`;
  const divider = (
    <div className="flex items-center gap-3 py-1">
      <hr className={`flex-1 ${"border-white/40"}`} />
      <span className={`text-sm ${"text-white/80"}`}>or</span>
      <hr className={`flex-1 ${"border-white/40"}`} />
    </div>
  );

  return (
    <div className="relative min-h-screen" style={{ backgroundColor: LOGIN_BG_FILL }}>
      {/* The picture appears whole, never painting in strips: hidden until
          decoded (at once when it's already cached, else a short fade). */}
      <div
        aria-hidden
        className={`absolute inset-0 bg-cover bg-center ${
          bgReady === "instant" ? "" : "transition-opacity duration-300"
        } ${bgReady ? "opacity-100" : "opacity-0"}`}
        style={{ backgroundImage: `url('${LOGIN_BG}')` }}
      />
      {/* Mobile: single centered column. Desktop: two-column grid */}
      <div className="relative flex min-h-screen flex-col items-center justify-center lg:grid lg:grid-cols-2 lg:items-stretch lg:justify-normal">
        {/* Left — wordmark */}
        <div className="mb-8 flex justify-center lg:mb-0 lg:items-center lg:px-16">
          <Link to="/">
            <img src={wordmark} alt={"OpenWorship"} className="w-45 lg:w-80" />
          </Link>
        </div>

        {/* Right — form or success */}
        <div
          className={`flex w-full items-center justify-center px-8 ${nativeApp ? "pb-20" : "pb-8"} lg:px-16 lg:py-0`}
        >
          <div className="w-full max-w-sm">
            {visitorMadeWork && (
              <p
                className={`mb-6 rounded-2xl bg-background px-5 py-4 text-center ${VISITOR_WARNING_CLASS}`}
              >
                {SIGN_IN_LOSES_WORK}
              </p>
            )}
            <div className="space-y-3">
              {mode === "local" ? (
                <>
                  <p className={`mono uppercase text-center text-[11px] ${"text-white/70"}`}>
                    Test sign-in
                  </p>
                  {people.map((p) => (
                    <button
                      key={p.email}
                      type="button"
                      disabled={submitting}
                      onClick={() => testSignIn(p.email, p.name)}
                      className={filled}
                    >
                      {p.name}
                    </button>
                  ))}
                  {divider}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (email.trim()) void testSignIn(email);
                    }}
                    className="space-y-3"
                  >
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="email address"
                      required
                      className={`mono uppercase text-sm w-full rounded-full bg-transparent px-6 py-3 text-center outline-none ${"border border-white/60 text-white placeholder-white/50 focus:border-white"}`}
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className={`mono uppercase ${btnText} w-full rounded-full px-6 py-3 transition hover:opacity-90 disabled:opacity-50 ${ssoBtn}`}
                    >
                      {submitting ? "signing in…" : "sign in"}
                    </button>
                  </form>
                </>
              ) : (
                providers.map((p, i) => (
                  <button
                    key={p}
                    type="button"
                    disabled={submitting || mode === null}
                    onClick={() => provider(p)}
                    className={
                      i === 0
                        ? filled
                        : `mono uppercase ${btnText} w-full rounded-full px-6 py-3 transition hover:opacity-90 disabled:opacity-50 ${ssoBtn}`
                    }
                  >
                    sign in with {PROVIDER_LABEL[p]}
                  </button>
                ))
              )}

              {error && <p className={`pt-1 text-center text-sm ${"text-white/80"}`}>{error}</p>}

              <p className={`pt-2 text-center text-[11px] ${"text-white/50"}`}>
                By signing in, you agree to the online terms of our{" "}
                <Link
                  to="/legal"
                  hash="terms-online"
                  onClick={markBackToLogin}
                  className={`underline ${"hover:text-white/80"}`}
                >
                  Terms of Use
                </Link>{" "}
                and{" "}
                <Link
                  to="/legal"
                  hash="privacy-online"
                  onClick={markBackToLogin}
                  className={`underline ${"hover:text-white/80"}`}
                >
                  Privacy Policy
                </Link>
                .
              </p>
            </div>
          </div>
        </div>
      </div>
      {/* The app has no browser Back: leave sign in from here, at the foot,
          in the same pill as Sign in with Google. */}
      {nativeApp && (
        <div className="absolute inset-x-0 bottom-0 flex justify-center px-8 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]">
          <button
            type="button"
            onClick={() =>
              window.history.length > 1 ? window.history.back() : navigate({ to: "/" })
            }
            className={`mono uppercase ${btnText} w-full max-w-sm rounded-full border px-6 py-3 transition hover:opacity-70 ${"border-white text-white"}`}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
