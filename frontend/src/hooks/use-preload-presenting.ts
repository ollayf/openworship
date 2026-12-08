import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";

const AFTER_MS = 1500;
const ROUTES = ["/present", "/output"] as const;

export function usePreloadPresenting() {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = () => {
      window.removeEventListener("online", soon);
      for (const id of ROUTES) {
        const route = router.routesById[id];
        if (route) void router.loadRouteChunk(route)?.catch(() => {});
      }
    };
    const soon = () => {
      if (navigator.onLine === false) {
        window.addEventListener("online", soon);
        return;
      }
      timer = setTimeout(load, AFTER_MS);
    };
    soon();
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", soon);
    };
  }, [router]);
}
