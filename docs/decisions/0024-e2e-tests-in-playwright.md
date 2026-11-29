# 24. End-to-end tests in Playwright, against the real backend with a fake model

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

None of DashGen's tests ran in a real browser. The page's tests run on jsdom, which has no canvas and no layout, so the chart there is a stand-in, and a fake EventSource plays the backend. The backend's tests skip HTTP with `app.inject()`. So nothing checked that the built page and the backend work together: the stream through a proxy, the chart that AG Charts draws, or the layout on a phone, which was checked by hand. The options were:

- **The tool:** Playwright, Cypress, or Vitest's browser mode.
- **The backend:** a stub of the API, the real backend with a fake model, or the real model.
- **When:** in `make check`, or in a command and a CI job of their own.

## Decision

- **Playwright, on Chromium only.** It drives a real browser from TypeScript, runs tests in parallel, and keeps a trace and a screenshot of each failure. Cypress runs inside the page, which makes a second tab, like a share link's, hard. Vitest's browser mode tests components, not the whole page with its backend.
- **The built page and the real backend, with a fake model.** Vite's preview serves the build, with the same proxy as in development, and the backend is built as `src/server.ts` builds it, on a fresh database with the sample data, and DynamoDB Local. Only the model is fake: it answers each test's question from a script (`e2e/questions.ts`), so the tools run for real, and the tests never call Gemini or Claude. A stub of the API would test the page against our idea of the backend, not the backend. The backend's clock is fixed at its start, for the sample data and every query: on the real clock, a question asked after midnight UTC would find today empty.
- **Off the internet:** each test's browser can reach only the page's server. Cloudflare's Turnstile script doesn't load, so questions go without a token, and the e2e backend has no bot check.
- **A visitor IP per test,** in a header that the e2e backend reads as the real one reads CloudFront's, so the rate limit's 10 questions a minute never cut a test short.
- **`make e2e` and a CI job of their own, not `make check`.** They need a browser, and `make check` runs after each of Claude Code's turns. In CI they run beside `check`, and the deploys still wait only for `check`.
- **Their own ports, 3100 and 4174,** so `make dev` can run beside them.

## Consequences

- The page, the stream and the chart are tested together, in a real browser, on a desktop and at phone widths of 390 and 320 px, for $0. The first 7 tests take about 3 seconds on a laptop.
- One more dev dependency, `@playwright/test`, and a browser to download: Chromium's headless shell, 100.8 MiB, once per machine and on each CI run.
- `make check` doesn't run them, so a change can break them until `make e2e` or CI runs. They find elements by role and text, as a visitor does, so a new label breaks them too.
- Only Chromium: a bug that only Safari or Firefox shows still needs a check by hand.
- End-to-end tests are slower and break more easily than unit tests, so there are few of them, one per thing a visitor does, and the details stay in the unit tests.
