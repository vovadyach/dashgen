import { ask, expect, test } from "./fixtures.ts";
import { CHART_QUESTION, CHART_TITLE } from "./questions.ts";

// A common phone, and the narrowest one the page is made for.
for (const width of [390, 320]) {
  test.describe(`on a phone ${String(width)} px wide`, () => {
    test.use({
      viewport: { width, height: 800 },
      isMobile: true,
      hasTouch: true,
    });

    test("the chart and its data table fit, with no sideways scroll", async ({
      page,
    }) => {
      await ask(page, CHART_QUESTION);
      await expect(
        page.getByRole("heading", { name: CHART_TITLE, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Download PNG" }),
      ).toBeVisible();
      // The table is the widest part: it must scroll in its own box.
      await page.getByRole("button", { name: "Data table" }).click();
      await expect(page.getByRole("table").first()).toBeVisible();
      const { laidOut, scrolls } = await page.evaluate(() => ({
        laidOut: document.documentElement.clientWidth,
        scrolls: document.documentElement.scrollWidth,
      }));
      // At the phone's own width, as the viewport meta tag asks: without it,
      // a phone lays the page out 980 px wide, then shrinks it to fit.
      expect(laidOut).toBe(width);
      expect(scrolls).toBe(laidOut);
    });
  });
}
