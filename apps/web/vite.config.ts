import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { lingui } from "@lingui/vite-plugin";
import path from "node:path";
import { clinicPwa } from "./pwa.config";

export default defineConfig({
  plugins: [react(), lingui({ macroTransform: true }), tailwindcss(), clinicPwa()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@clinic-core": path.resolve(import.meta.dirname, "../shared/clinic-core/src"),
      "@vetcare/api-client": path.resolve(import.meta.dirname, "../../packages/api-client/src/index.ts"),
      "@vetcare/sync-engine": path.resolve(import.meta.dirname, "../../packages/sync-engine/src/index.ts"),
    },
  },
  server: {
    // Pin IPv4: on this machine `localhost` otherwise binds ::1 only,
    // which the Tauri WebView (127.0.0.1) cannot reach in dev.
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    // Fonts live in the repo-root shared/design/fonts (ADR-0034); the dev
    // server must be allowed to serve them from outside the app root.
    fs: {
      allow: [path.resolve(import.meta.dirname, "..")],
    },
  },
  clearScreen: false,
});
