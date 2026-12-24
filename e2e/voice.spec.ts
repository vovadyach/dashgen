import { expect, open, test } from "./fixtures.ts";
import { CHART_QUESTION, CHART_TITLE } from "./questions.ts";

/**
 * The browser's speech recognition, played in the page. Chromium's real one
 * sends the audio to Google, which the tests can't reach, and there's no
 * microphone here anyway. Started, it hears the question's first words, then
 * all of it, then stops at the pause, as Chrome does.
 */
function fakeSpeech(question: string) {
  type Handler = ((event: unknown) => void) | null;
  class FakeRecognition {
    lang = "";
    continuous = true;
    interimResults = false;
    maxAlternatives = 1;
    onresult: Handler = null;
    onerror: Handler = null;
    onend: Handler = null;
    start() {
      const firstWords = question.split(" ").slice(0, 3).join(" ");
      setTimeout(() => {
        this.onresult?.({ results: [[{ transcript: firstWords }]] });
      }, 50);
      setTimeout(() => {
        this.onresult?.({ results: [[{ transcript: question }]] });
      }, 100);
      setTimeout(() => {
        this.onend?.(null);
      }, 150);
    }
    abort() {
      // Nothing to stop: it hears nothing after its end.
    }
  }
  Object.assign(window, {
    SpeechRecognition: FakeRecognition,
    webkitSpeechRecognition: FakeRecognition,
  });
}

test.describe("a spoken question", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(fakeSpeech, CHART_QUESTION);
  });

  test("fills the box, waits, and Enter gets the chart", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Speak instead of typing" }).click();
    await expect(page.getByLabel("Your question")).toHaveValue(CHART_QUESTION);
    // The browser stopped at the pause, and nothing was asked yet.
    await expect(
      page.getByRole("button", { name: "Speak instead of typing" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: CHART_TITLE })).toHaveCount(
      0,
    );

    // The focus moved from the mic to the box, so Enter asks, rather than
    // pressing the mic again.
    await expect(page.getByLabel("Your question")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: CHART_TITLE, exact: true }),
    ).toBeVisible();
  });

  test.describe("on the narrowest phone", () => {
    test.use({
      viewport: { width: 320, height: 800 },
      isMobile: true,
      hasTouch: true,
    });

    test("the mic fits beside the box and Ask, with no sideways scroll", async ({
      page,
    }) => {
      await open(page);
      await expect(
        page.getByRole("button", { name: "Speak instead of typing" }),
      ).toBeVisible();
      const box = await page.getByLabel("Your question").boundingBox();
      // Room for a few words a line, at least.
      expect(box?.width).toBeGreaterThanOrEqual(150);
      const { laidOut, scrolls } = await page.evaluate(() => ({
        laidOut: document.documentElement.clientWidth,
        scrolls: document.documentElement.scrollWidth,
      }));
      expect(laidOut).toBe(320);
      expect(scrolls).toBe(laidOut);
    });
  });
});
