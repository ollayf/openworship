const KEY = "ow-reloaded-for-new-build";
const AGAIN_AFTER_MS = 60_000;

type Deps = {
  target: Pick<Window, "addEventListener">;
  store: Pick<Storage, "getItem" | "setItem">;
  reload: () => void;
  now: () => number;
  online: () => boolean;
};

export function reloadOnStaleBuild(deps: Partial<Deps> = {}): void {
  const {
    target = window,
    store = sessionStorage,
    reload = () => window.location.reload(),
    now = Date.now,
    online = () => navigator.onLine !== false,
  } = deps;
  target.addEventListener("vite:preloadError", (event) => {
    if (!online()) return;
    const last = Number(store.getItem(KEY) ?? 0);
    if (now() - last < AGAIN_AFTER_MS) return;
    store.setItem(KEY, String(now()));
    event.preventDefault();
    reload();
  });
}
