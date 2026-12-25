// SPDX-License-Identifier: AGPL-3.0-or-later
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { SEGMENTS_DEV_PATH } from "./src/segments-dev-path.ts";
import { iptvProxyPlugin } from "./vite-plugin-iptv-proxy.ts";

// No aliases needed: pnpm workspace resolution maps @shrimpler/* to package
// source via their "exports" fields.
export default defineConfig({
  // iptvProxyPlugin is dev-only (apply: "serve") — see vite-plugin-iptv-proxy.ts.
  plugins: [react(), iptvProxyPlugin()],
  server: {
    // Stands in for packages/segments-relay (ADR-0035).
    proxy: {
      [SEGMENTS_DEV_PATH]: {
        target: "https://api.introdb.app",
        changeOrigin: true,
        rewrite: (path) => path.slice(SEGMENTS_DEV_PATH.length),
      },
    },
  },
  build: {
    // hls.js (~0.5 MB) is dynamically imported into its own chunk and fetched
    // only when a live stream plays (see players/hls-engine.ts), so its size is
    // intentional and off the initial load path — lift the warning above it.
    chunkSizeWarningLimit: 600,
  },
});
