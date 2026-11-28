export function startErrorReporting(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  if (!dsn) return;
  void import("@sentry/browser").then((Sentry) => {
    Sentry.init({ dsn, tracesSampleRate: 0, environment: import.meta.env.MODE });
  });
}
