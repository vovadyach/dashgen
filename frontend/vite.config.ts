import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { ProxyOptions } from "vite";
import { defineConfig } from "vitest/config";

import { BACKEND_PORT } from "../e2e/ports.ts";
import { firstPaint } from "./first-paint.ts";

// The page calls /api, the paths CloudFront will forward to the backend
// (ADR-0003). Locally, Vite forwards them to the backend on :3000, and in its
// e2e mode (vite preview --mode e2e) to the one the e2e tests start
// (e2e/playwright.config.ts), so the two can run side by side.
const api = (target: string): ProxyOptions => ({
  target,
  // When the backend stops in the middle of a stream, as node --watch does on
  // every save, the page's response ends too. Vite's proxy would keep it
  // open, and EventSource would wait forever instead of reconnecting.
  configure: (proxy) => {
    proxy.on("proxyRes", (backend, _request, page) => {
      backend.on("close", () => {
        if (!backend.complete) page.destroy();
      });
    });
  },
});

export default defineConfig(({ mode }) => {
  const port = mode === "e2e" ? BACKEND_PORT : 3000;
  const proxy = { "/api": api(`http://localhost:${String(port)}`) };
  return {
    plugins: [react(), tailwindcss(), firstPaint()],
    server: { proxy },
    preview: { proxy },
    // AG Charts is about 1.3 MB minified, 390 KB gzipped, so Vite's 500 KB
    // warning would fire on every build. It loads on its own, after the first
    // question (ADR-0012).
    build: { chunkSizeWarningLimit: 1400 },
    test: {
      environment: "jsdom",
      setupFiles: ["test/setup.ts"],
      // West of UTC, where a day labeled in local time shows as the day before.
      env: { TZ: "America/Los_Angeles" },
    },
  };
});
