import { createHash } from "node:crypto";

import { expect, type Page, test as base } from "@playwright/test";

import { VIEWER_IP_HEADER } from "./ports.ts";

/**
 * Playwright's test, with each test's browser kept off the internet: any
 * request that isn't to the page's own server fails. So Cloudflare's Turnstile
 * script never loads, and questions go without a token, which the e2e backend
 * lets through, since it has no bot check. Each test also gets its own visitor
 * IP, so the rate limit's 10 questions a minute are its own, and a retry gets
 * fresh ones.
 */
export const test = base.extend({
  context: async ({ context, baseURL }, use, testInfo) => {
    const origin = new URL(baseURL ?? "http://localhost").origin;
    await context.route(
      (url) => url.origin !== origin,
      (route) => route.abort(),
    );
    await context.setExtraHTTPHeaders({
      [VIEWER_IP_HEADER]: viewerIp(
        `${testInfo.testId}:${String(testInfo.retry)}`,
      ),
    });
    await use(context);
  },
});

export { expect };

/** An IP in 10.0.0.0/8, made from `seed`. */
function viewerIp(seed: string): string {
  const hash = createHash("sha256").update(seed).digest();
  return `10.${[...hash.subarray(0, 3)].join(".")}`;
}

/** Opens the page, and waits for its health check to pass. */
export async function open(page: Page) {
  const healthy = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/health" && response.ok(),
  );
  await page.goto("/");
  await healthy;
}

/** Opens the page, waits for its health check to pass, and asks `question`. */
export async function ask(page: Page, question: string) {
  await open(page);
  const box = page.getByLabel("Your question");
  await box.fill(question);
  await box.press("Enter");
}
