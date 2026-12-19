import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

const api = `http://127.0.0.1:${process.env.OW_DEV_API_PORT ?? "8000"}`;

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

const hostedPageHeaders = (): Plugin => ({
  name: "hosted-page-headers",
  configureServer(server) {
    const rules: HeaderRule[] =
      JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")).headers ?? [];
    server.middlewares.use((req, res, next) => {
      const path = (req.url ?? "").split("?")[0];
      for (const rule of rules) {
        if (rule.source === path) for (const h of rule.headers) res.setHeader(h.key, h.value);
      }
      next();
    });
  },
});

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    tsconfigPaths(),
    hostedPageHeaders(),
  ],
  resolve: { dedupe: ["react", "react-dom", "@tanstack/react-router"] },
  worker: { format: "es" },
  build: { rollupOptions: { maxParallelFileOps: 64 } },
  server: {
    proxy: {
      "/api": { target: api, ws: true },
      "^/(\\.well-known/(oauth-protected-resource|oauth-authorization-server|openid-configuration)|register)([/?]|$)":
        { target: api },
    },
  },
});
