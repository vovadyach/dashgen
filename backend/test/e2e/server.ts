// The backend the e2e tests run against (e2e/, ADR-0024), built as
// src/server.ts builds the real one, but with the fake model in model.ts, a
// fresh database with the sample data and a daily cap table of its own, on
// the test Postgres and DynamoDB Local that compose.test.yaml starts. There's
// no bot check, and a visitor's IP comes from VIEWER_IP_HEADER, which each
// test sets. Playwright starts it, and stops it with SIGTERM, which drops the
// database and the table, even when it comes during the start. A start that
// fails part way drops them too.
import {
  BACKEND_PORT,
  PAGE_PORT,
  VIEWER_IP_HEADER,
} from "../../../e2e/ports.ts";
import { buildApp } from "../../src/app.ts";
import { NO_BOT_CHECK } from "../../src/bots/index.ts";
import { createDailyCap } from "../../src/cap/index.ts";
import { loadConfig } from "../../src/config.ts";
import { consoleLogger } from "../../src/logger.ts";
import { createMetrics } from "../../src/metrics/index.ts";
import { seedMetrics } from "../../src/metrics/seed.ts";
import { saveRun } from "../../src/runs/index.ts";
import { VALID_ENV } from "../fixtures/config.ts";
import { createTestDb } from "../helpers/db.ts";
import { createTestTable } from "../helpers/dynamo.ts";
import { e2eModel } from "./model.ts";

// Playwright stops the backend with SIGTERM, and Ctrl+C sends SIGINT. Either
// can come during the start, so they're caught from the first line.
const stopping = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stopping.abort();
  });
}

const config = loadConfig({
  ...VALID_ENV,
  ALLOWED_ORIGINS: `http://localhost:${String(PAGE_PORT)}`,
  PORT: String(BACKEND_PORT),
  VIEWER_IP_HEADER,
  // Only what's wrong, which Playwright shows beside the tests' output.
  LOG_LEVEL: "warn",
});

// The clock for the seed and every query, fixed at the start, so the data
// always reaches the end of a query's window. On the real clock, a question
// asked after midnight UTC would find today empty: a chart of 6 days, not 7.
const now = new Date();

// What the start has made so far, to drop when the backend closes, or when the
// start fails or is stopped.
const made: { drop: () => Promise<void> }[] = [];

/** Drops all of them at once, so one that fails doesn't keep the others. */
async function dropMade() {
  const results = await Promise.allSettled(
    made.splice(0).map((resource) => resource.drop()),
  );
  const failed = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (failed) {
    throw new Error("The e2e backend didn't drop all it made.", {
      cause: failed.reason,
    });
  }
}

/**
 * Keeps `resource`, to drop later. A signal that came while it was made stops
 * the start here, before more work: Playwright kills the backend 5 seconds
 * after its SIGTERM, which a slow step could use up.
 */
function keep<T extends { drop: () => Promise<void> }>(resource: T): T {
  made.push(resource);
  stopping.signal.throwIfAborted();
  return resource;
}

/**
 * Makes the database and the table, seeds the data and starts the app. A
 * signal stops it at the next step, or the seed at its next batch: then it
 * drops what it made, and returns no app.
 */
async function start() {
  try {
    const testDb = keep(await createTestDb());
    const table = keep(await createTestTable());
    await seedMetrics(testDb.db, now, { signal: stopping.signal });
    stopping.signal.throwIfAborted();
    const app = await buildApp(config, {
      logger: true,
      runs: () => ({
        model: e2eModel(),
        // On the backend's clock, not the run's.
        metrics: (_runClock, log, deadline) =>
          createMetrics(testDb.db, { now: () => now, log, signal: deadline }),
        save: (run, log) => saveRun(testDb.db, run, { log }),
        cap: createDailyCap(table.client, {
          table: table.table,
          limit: config.dailyCap,
        }),
        botCheck: NO_BOT_CHECK,
        close: dropMade,
      }),
    });
    await app.listen({ host: config.host, port: config.port });
    return app;
  } catch (error) {
    // The start's own error is the one to show: a failed drop is only logged.
    await dropMade().catch((dropError: unknown) => {
      consoleLogger().error(
        { err: dropError },
        "the e2e backend didn't drop what it made",
      );
    });
    // Stopped by a signal, the start has nothing to report.
    if (stopping.signal.aborted) return undefined;
    throw error;
  }
}

const app = await start();
if (app) {
  /** Closes the app, which drops what the start made. */
  const close = () => {
    app.close().catch((error: unknown) => {
      app.log.error(error, "the e2e backend didn't close cleanly");
      process.exitCode = 1;
    });
  };
  // A signal that came while the app was built or started closes it now.
  if (stopping.signal.aborted) {
    close();
  } else {
    stopping.signal.addEventListener("abort", close, { once: true });
  }
}
