import { DEMO_VIDEO_URL } from "../frontend/src/demo.ts";
import { expect, test } from "./fixtures.ts";

// Between work sessions, CloudFront answers every /api request itself, with
// this 503 (infra/aws/always-on/api.tf). The tests' backend still runs, but
// these requests never reach it.
test.describe("between work sessions, when DashGen is offline", () => {
  test("the page says so from its first render, turns off asking, and links to the demo video", async ({
    page,
  }) => {
    let healthChecks = 0;
    await page.route("/api/**", (route) => {
      if (new URL(route.request().url()).pathname === "/api/health") {
        healthChecks++;
      }
      return route.fulfill({ status: 503, json: { status: "offline" } });
    });
    // As on a first visit, the page's code arrives after index.html's check
    // has CloudFront's answer, however long that takes. Only its entry script,
    // named in the index.html the page's server sends: the page takes that
    // answer as it starts, so a script asked for later, like the chart's,
    // would wait for it forever.
    const html = await (await page.request.get("/")).text();
    const entry = /<script type="module"[^>]* src="([^"]+)"/.exec(html)?.[1];
    if (entry === undefined) throw new Error("index.html names no script.");
    await page.route(entry, async (route) => {
      await page.waitForFunction(
        () => {
          const health: unknown = Reflect.get(window, "dashgenHealth");
          return (
            typeof health === "object" && health !== null && "answer" in health
          );
        },
        undefined,
        { polling: 50 },
      );
      await route.continue();
    });
    // What React's first render shows: the first time the question box is on
    // the page, before anything can change it.
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        const box = document.querySelector("textarea");
        if (!box) return;
        observer.disconnect();
        document.documentElement.dataset.firstRender = JSON.stringify({
          banner: document.body.textContent.includes(
            "The live demo is offline.",
          ),
          asking: !box.disabled,
        });
      }).observe(document, { childList: true, subtree: true });
    });

    await page.goto("/");
    await expect(page.getByText("The live demo is offline.")).toBeVisible();
    expect(
      JSON.parse(
        (await page.locator("html").getAttribute("data-first-render")) ?? "{}",
      ),
    ).toEqual({ banner: true, asking: false });
    await expect(page.getByLabel("Your question")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Ask" })).toBeDisabled();
    await expect(
      page.getByRole("link", { name: "Watch the demo video" }),
    ).toHaveAttribute("href", DEMO_VIDEO_URL);
    // One check: index.html's, which the page's code takes over rather than
    // asking again.
    await page.waitForLoadState("networkidle");
    expect(healthChecks).toBe(1);
  });
});
