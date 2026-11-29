import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";

import { BACKEND_PORT, PAGE_PORT } from "./ports.ts";

// `make e2e` runs these tests (ADR-0024): it starts the test containers and
// builds the page first, and Playwright starts the two servers below.
const root = fileURLToPath(new URL("..", import.meta.url));
// Playwright's output goes in e2e/, which .gitignore and ESLint skip, wherever
// it runs from: by default it would go next to package.json, at the root.
const output = (folder: string) =>
  fileURLToPath(new URL(folder, import.meta.url));
const ci = process.env.CI !== undefined;

export default defineConfig({
  testDir: ".",
  // The tests share one backend, whose fake model answers by question, so
  // they can run at the same time.
  fullyParallel: true,
  forbidOnly: ci,
  // One more try on CI, where a slow runner can miss a timeout.
  retries: ci ? 1 : 0,
  outputDir: output("test-results"),
  reporter: [
    [ci ? "github" : "list"],
    ["html", { open: "never", outputFolder: output("playwright-report") }],
  ],
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${String(PAGE_PORT)}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // The backend with a fake model, a database of its own and no bot check.
      command: "node backend/test/e2e/server.ts",
      cwd: root,
      url: `http://localhost:${String(BACKEND_PORT)}/api/health`,
      reuseExistingServer: false,
      // Its warnings and errors show beside the tests' own output.
      stdout: "pipe",
      // So it closes, and drops its database and table.
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    },
    {
      // The built page, with /api sent to the backend above.
      command: `npm run preview --workspace frontend -- --mode e2e --port ${String(PAGE_PORT)} --strictPort`,
      cwd: root,
      url: `http://localhost:${String(PAGE_PORT)}`,
      reuseExistingServer: false,
    },
  ],
});
