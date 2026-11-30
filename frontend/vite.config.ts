import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    tsconfigPaths(),
  ],
  resolve: { dedupe: ["react", "react-dom", "@tanstack/react-router"] },
  worker: { format: "es" },
  build: { rollupOptions: { maxParallelFileOps: 64 } },
  server: {
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${process.env.OW_DEV_API_PORT ?? "8000"}`,
        ws: true,
      },
    },
  },
});
