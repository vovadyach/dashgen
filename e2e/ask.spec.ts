import type { Page } from "@playwright/test";

import { ask, expect, test } from "./fixtures.ts";
import {
  CHART_QUESTION,
  CHART_TITLE,
  CLARIFY_CHOICES,
  CLARIFY_MESSAGE,
  DECLINE_REASON,
  FAILING_QUESTION,
  JUNK_QUESTION,
  VAGUE_QUESTION,
} from "./questions.ts";

test.describe("a question", () => {
  test("gets the agent's chart, drawn", async ({ page }) => {
    await ask(page, CHART_QUESTION);
    await expect(
      page.getByRole("heading", { name: CHART_TITLE, exact: true }),
    ).toBeVisible();
    // Download PNG shows once AG Charts has made the chart. Its canvas paints
    // a moment later, which theme.spec.ts checks.
    await expect(
      page.getByRole("button", { name: "Download PNG" }),
    ).toBeVisible();
    await expect(page.locator("canvas").first()).toBeVisible();
  });

  test("that's vague gets a question back, and a choice gets the chart", async ({
    page,
  }) => {
    await ask(page, VAGUE_QUESTION);
    await expect(
      page.getByRole("heading", { name: CLARIFY_MESSAGE, exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: CLARIFY_CHOICES[0], exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: CHART_TITLE, exact: true }),
    ).toBeVisible();
  });

  test("that isn't about the metrics is declined, with examples to try", async ({
    page,
  }) => {
    await ask(page, JUNK_QUESTION);
    await expect(
      page.getByRole("heading", { name: DECLINE_REASON, exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Try one of these:")).toBeVisible();
  });

  // The backend logs this run's error, which shows as a [WebServer] line.
  test("gets the error when the model is down, and the run ends", async ({
    page,
  }) => {
    await ask(page, FAILING_QUESTION);
    const failed = page
      .getByRole("alert")
      .filter({ hasText: "No answer this time" });
    await expect(failed).toContainText(
      "The AI model can't answer right now. Try again in a moment.",
    );
    await expect(
      failed.getByRole("button", { name: "Try again" }),
    ).toBeVisible();
    // The question is over: the box offers Ask again, not Stop.
    await expect(page.getByRole("button", { name: "Ask" })).toBeVisible();
  });
});

test.describe("a share link", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("opens the same chart in a new tab, with no run", async ({
    page,
    context,
  }) => {
    await ask(page, CHART_QUESTION);
    await expect(
      page.getByRole("heading", { name: CHART_TITLE, exact: true }),
    ).toBeVisible();
    const values = await dayByDay(page);
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByText("Link copied.", { exact: true })).toBeVisible();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toContain("#chart=");

    const opened = await context.newPage();
    const asked: string[] = [];
    opened.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/ask") {
        asked.push(request.url());
      }
    });
    await opened.goto(link);
    await expect(
      opened.getByRole("heading", { name: CHART_TITLE, exact: true }),
    ).toBeVisible();
    await expect(
      opened.getByText("Opened from a link, which carries its own numbers."),
    ).toBeVisible();
    // The link carries the chart's numbers, so the new tab shows the same ones.
    expect(await dayByDay(opened)).toEqual(values);
    expect(asked).toEqual([]);
  });
});

/** Every value of the chart on `page`: its Day by day table's rows, one a day. */
async function dayByDay(page: Page): Promise<string[]> {
  await page.getByRole("button", { name: "Data table" }).click();
  await page.locator("summary", { hasText: "Day by day" }).click();
  const rows = page
    .getByRole("table", { name: "Day by day" })
    .locator("tbody tr");
  // 7 days, today's included.
  await expect(rows).toHaveCount(7);
  return rows.allInnerTexts();
}
