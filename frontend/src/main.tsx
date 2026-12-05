import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { getRouter } from "./router";
import "./styles.css";
import { startErrorReporting } from "./lib/error-reporting";
import { reloadOnStaleBuild } from "./lib/stale-build";

startErrorReporting();
reloadOnStaleBuild();

const router = getRouter();

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
