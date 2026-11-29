import { defineConfig } from "@playwright/test";

import config from "./playwright.config.ts";

// `make e2e-watch`: the same tests, one at a time, in a Chromium window you can
// watch, with a pause before each step. For watching, not for CI.
export default defineConfig(config, {
  workers: 1,
  fullyParallel: false,
  retries: 0,
  // With the pauses, a test takes seconds instead of a fraction of one.
  timeout: 120_000,
  reporter: "list",
  use: { headless: false, launchOptions: { slowMo: 900 } },
});
