import type { Page } from "@playwright/test";

import { ask, expect, test } from "./fixtures.ts";
import { CHART_QUESTION } from "./questions.ts";

test.describe("the theme", () => {
  test("is the system's on a first visit, then the visitor's choice, even after a reload", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    // No choice saved yet, so index.html's script takes the system's.
    const toLight = page.getByRole("button", { name: "Use the light theme" });
    await expect(toLight).toBeVisible();
    expect(await pageShade(page)).toBe("dark");

    await toLight.click();
    const toDark = page.getByRole("button", { name: "Use the dark theme" });
    await expect(toDark).toBeVisible();
    expect(await pageShade(page)).toBe("light");

    // The choice is saved, and beats the system's.
    await page.reload();
    await expect(toDark).toBeVisible();
    expect(await pageShade(page)).toBe("light");
  });

  test("reaches the chart, whose canvas has its own colors", async ({
    page,
  }) => {
    await ask(page, CHART_QUESTION);
    // AG Charts paints its canvas a moment after the chart shows, and again
    // after each switch, so each check waits for a painted pixel. Playwright's
    // browser asks for the light theme.
    await expect.poll(() => chartShade(page)).toBe("light");

    await page.getByRole("button", { name: "Use the dark theme" }).click();
    expect(await pageShade(page)).toBe("dark");
    await expect.poll(() => chartShade(page)).toBe("dark");

    await page.getByRole("button", { name: "Use the light theme" }).click();
    expect(await pageShade(page)).toBe("light");
    await expect.poll(() => chartShade(page)).toBe("light");
  });
});

/**
 * "dark" or "light", from a pixel's red, green, blue and alpha, 0 to 255 each.
 * Only a painted pixel has a shade: a blank canvas is transparent black.
 */
function shade([red, green, blue, alpha]: number[]): string {
  if (
    red === undefined ||
    green === undefined ||
    blue === undefined ||
    alpha === undefined
  ) {
    return "no pixel";
  }
  if (alpha < 255) return `not painted (alpha ${String(alpha)})`;
  return (red + green + blue) / 3 < 128 ? "dark" : "light";
}

/** The shade of the page's background, drawn as a pixel, whatever CSS format its color is in. */
async function pageShade(page: Page): Promise<string> {
  const rgba = await page.evaluate(() => {
    const pixel = document.createElement("canvas").getContext("2d");
    if (!pixel) return [];
    pixel.fillStyle = getComputedStyle(document.body).backgroundColor;
    pixel.fillRect(0, 0, 1, 1);
    return [...pixel.getImageData(0, 0, 1, 1).data];
  });
  return shade(rgba);
}

/** The shade of the chart's background, from a pixel near its canvas's top left corner. */
async function chartShade(page: Page): Promise<string> {
  const rgba = await page.evaluate(() => {
    const corner = document
      .querySelector("canvas")
      ?.getContext("2d")
      ?.getImageData(2, 2, 1, 1).data;
    return corner ? [...corner] : [];
  });
  return shade(rgba);
}
