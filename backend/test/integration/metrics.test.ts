import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { MetricsResult } from "@dashgen/contracts";
import { and, eq, gte, lt, max } from "drizzle-orm";

import { createDb, isRetryable } from "../../src/db.ts";
import type { Logger } from "../../src/logger.ts";
import { createMetrics, MetricsError } from "../../src/metrics/index.ts";
import { points } from "../../src/metrics/schema.ts";
import { seedMetrics } from "../../src/metrics/seed.ts";
import { buildChart } from "../../src/agent/chart.ts";
import { DAY_MS, HOUR_MS } from "../../src/metrics/time.ts";
import { NOW } from "../fixtures/metrics.ts";
import { createTestDb, type TestDb, unreachableDb } from "../helpers/db.ts";
import { type LogLine, recordingLogger } from "../helpers/logger.ts";

let testDb: TestDb | undefined;

before(async () => {
  testDb = await createTestDb();
  await seedMetrics(testDb.db, NOW);
});

after(() => testDb?.drop());

const db = () => {
  assert.ok(testDb);
  return testDb.db;
};

const metrics = () => createMetrics(db(), { now: () => NOW });

// For tests that change the data: puts it back, so test order doesn't matter.
const reseed = async () => {
  await seedMetrics(db(), NOW);
};

describe("metrics module", () => {
  describe("seedMetrics", () => {
    it("replaces the data when run again, instead of adding to it", async () => {
      assert.equal(await seedMetrics(db(), NOW), 7_200);
      assert.equal(await db().$count(points), 7_200);

      const [range] = await db()
        .select({ last: max(points.recordedAt) })
        .from(points);
      assert.ok(range);
      assert.equal(range.last?.toISOString(), "2026-10-27T10:00:00.000Z");
    });

    it("stops before its next batch once its signal aborts, and keeps the old data", async () => {
      // A day later, so the data it would write ends a day later too.
      const seeding = seedMetrics(db(), new Date(NOW.getTime() + DAY_MS), {
        signal: AbortSignal.abort(),
      });
      await assert.rejects(seeding, { name: "AbortError" });
      assert.equal(await db().$count(points), 7_200);

      const [range] = await db()
        .select({ last: max(points.recordedAt) })
        .from(points);
      assert.ok(range);
      assert.equal(range.last?.toISOString(), "2026-10-27T10:00:00.000Z");
    });
  });

  describe("listServices", () => {
    it("lists every service, and each metric's unit and rollup", async () => {
      const catalog = await metrics().listServices();

      assert.equal(catalog.services.length, 5);
      assert.ok(catalog.services.includes("payments-service"));
      assert.deepEqual(catalog.metrics, [
        { name: "errors", unit: "count", rollup: "sum" },
        { name: "latency_ms", unit: "ms", rollup: "avg" },
      ]);
    });
  });

  describe("query", () => {
    it("gives 3 days in daily buckets, with today partial (the design's example)", async () => {
      const result = await metrics().query({
        service: "checkout-api",
        metric: "errors",
        days: 3,
      });

      MetricsResult.parse(result);
      // The same numbers as the example in docs/design.md.
      assert.deepEqual(result, {
        service: "checkout-api",
        metric: "errors",
        unit: "count",
        days: 3,
        bucket: "day",
        window: {
          from: "2026-10-25T00:00:00.000Z",
          to: "2026-10-27T10:00:00.000Z",
        },
        points: [
          { t: "2026-10-25T00:00:00.000Z", value: 38 },
          { t: "2026-10-26T00:00:00.000Z", value: 55 },
          { t: "2026-10-27T00:00:00.000Z", value: 16, partial: true },
        ],
        summary: {
          total: 109,
          avg: 1.85,
          min: 1,
          max: 4,
          maxAt: "2026-10-26T13:00:00.000Z",
          latest: 2,
        },
      });
    });

    it("ends a daily window at its last hour, so the same query made hours later the same day doesn't match, since today's bucket grows", async () => {
      const query = { service: "checkout-api", metric: "errors", days: 3 };
      const evening = createMetrics(db(), {
        now: () => new Date(NOW.getTime() + 8 * HOUR_MS),
      });

      const atTen = await metrics().query(query);
      const atSix = await evening.query({
        ...query,
        service: "payments-service",
      });

      assert.deepEqual(atTen.window, {
        from: "2026-10-25T00:00:00.000Z",
        to: "2026-10-27T10:00:00.000Z",
      });
      assert.deepEqual(atSix.window, {
        from: "2026-10-25T00:00:00.000Z",
        to: "2026-10-27T18:00:00.000Z",
      });
      // So a chart of the two is refused: today's point would hold 8 more
      // hours for one service than for the other.
      assert.throws(
        () =>
          buildChart(
            { type: "line", sources: ["q1", "q2"], title: "t" },
            new Map([
              ["q1", atTen],
              ["q2", atSix],
            ]),
          ),
        { name: "ToolError", message: /need the same hours/ },
      );
    });

    it("gives up to 2 days in hourly buckets", async () => {
      const result = await metrics().query({
        service: "auth-service",
        metric: "errors",
        days: 2,
      });

      assert.equal(result.bucket, "hour");
      assert.equal(result.points.length, 48);
      assert.equal(result.points.at(-1)?.t, "2026-10-27T10:00:00.000Z");
      assert.ok(result.points.every((p) => p.partial === undefined));
    });

    it("averages latency across a day, with no total", async () => {
      const result = await metrics().query({
        service: "search-service",
        metric: "latency_ms",
        days: 3,
      });

      const hours = await db()
        .select({ value: points.value })
        .from(points)
        .where(
          and(
            eq(points.service, "search-service"),
            eq(points.metric, "latency_ms"),
            gte(points.recordedAt, new Date("2026-10-26T00:00:00Z")),
            lt(points.recordedAt, new Date("2026-10-27T00:00:00Z")),
          ),
        );
      const average =
        hours.reduce((total, h) => total + h.value, 0) / hours.length;

      assert.equal(result.points[1]?.value, Math.round(average * 100) / 100);
      assert.equal(result.summary.total, undefined);
    });

    it("shows the payments-service error spike two days ago, well above the other days", async () => {
      const result = await metrics().query({
        service: "payments-service",
        metric: "errors",
        days: 3,
      });
      const [spikeDay, ...laterDays] = result.points;

      assert.ok(
        spikeDay && laterDays.every((day) => day.value < spikeDay.value),
      );
      assert.ok(result.summary.max > 4 * result.summary.avg);
      // And its worst hour is that day's, so a client can say when.
      assert.equal(result.summary.maxAt.slice(0, 10), spikeDay.t.slice(0, 10));
    });

    it("rejects unknown names, listing the known ones", async () => {
      await assert.rejects(
        metrics().query({ service: "billing", metric: "errors" }),
        (error: unknown) =>
          error instanceof MetricsError &&
          error.message.includes("payments-service"),
      );
      await assert.rejects(
        metrics().query({ service: "auth-service", metric: "cpu" }),
        MetricsError,
      );
    });

    it("takes 1 to 30 days, and says what's wrong with a bad value", async () => {
      await assert.rejects(
        metrics().query({
          service: "auth-service",
          metric: "errors",
          days: 31,
        }),
        {
          name: "MetricsError",
          message: /expected number to be <=30\n.*at days/,
        },
      );
      await assert.rejects(
        metrics().query({ service: "auth-service", metric: "errors", days: 0 }),
        {
          name: "MetricsError",
          message: /expected number to be >=1\n.*at days/,
        },
      );
    });

    it("logs missing hours as a warning", async (t) => {
      t.after(reseed);
      await db()
        .delete(points)
        .where(
          and(
            eq(points.service, "notifications-worker"),
            eq(points.metric, "latency_ms"),
            gte(points.recordedAt, new Date("2026-10-26T00:00:00Z")),
            lt(points.recordedAt, new Date("2026-10-26T06:00:00Z")),
          ),
        );
      const { log, lines } = recordingLogger();

      await createMetrics(db(), { now: () => NOW, log }).query({
        service: "notifications-worker",
        metric: "latency_ms",
        days: 3,
      });

      // Oct 25 00:00 to Oct 27 10:00 is 59 hours, and 6 are gone.
      assert.deepEqual(
        lines.filter((line) => line.level === "warn"),
        [
          {
            level: "warn",
            msg: "metrics data has missing hours",
            obj: {
              service: "notifications-worker",
              metric: "latency_ms",
              days: 3,
              bucket: "day",
              expectedHours: 59,
              foundHours: 53,
            },
          },
        ],
      );
    });

    it("shows a stale seed as a partial last day and a warning", async (t) => {
      t.after(reseed);
      // Seeded a day ago: the data ends at Oct 26 10:00.
      await seedMetrics(db(), new Date(NOW.getTime() - DAY_MS));
      const { log, lines } = recordingLogger();

      const result = await createMetrics(db(), { now: () => NOW, log }).query({
        service: "checkout-api",
        metric: "errors",
        days: 3,
      });

      assert.deepEqual(
        result.points.map((p) => [p.t, p.partial ?? false]),
        [
          ["2026-10-25T00:00:00.000Z", false],
          ["2026-10-26T00:00:00.000Z", true],
        ],
      );
      // 24 hours of Oct 25 and 11 of Oct 26, out of 59.
      const warning = lines.find((line) => line.level === "warn");
      assert.deepEqual(warning?.obj, {
        service: "checkout-api",
        metric: "errors",
        days: 3,
        bucket: "day",
        expectedHours: 59,
        foundHours: 35,
      });
    });
  });

  describe("when the database fails", () => {
    const retries = (lines: LogLine[]) =>
      lines.filter((line) => line.msg === "database call failed, retrying");

    it("tries each read once more, then gives up", async () => {
      const { log, lines } = recordingLogger();
      const down = unreachableDb(log);
      const failing = createMetrics(down, { log, retryDelayMs: () => 0 });
      try {
        await assert.rejects(failing.listServices(), (error) =>
          isRetryable(error),
        );
        await assert.rejects(
          failing.query({ service: "auth-service", metric: "errors" }),
          (error) => isRetryable(error),
        );
      } finally {
        await down.$client.end();
      }
      assert.equal(retries(lines).length, 2);
    });

    it("doesn't try a read again once the run is over", async () => {
      const { log, lines } = recordingLogger();
      const down = unreachableDb(log);
      const ended = createMetrics(down, { log, signal: AbortSignal.abort() });
      try {
        await assert.rejects(ended.listServices(), (error) =>
          isRetryable(error),
        );
      } finally {
        await down.$client.end();
      }
      assert.deepEqual(retries(lines), []);
    });

    it("starts no aggregation once its call is cancelled during the catalog's read", async () => {
      assert.ok(testDb);
      const cancel = new AbortController();
      const statements: object[] = [];
      // Cancels the call as its first read, the catalog's, starts.
      const log: Logger = {
        ...recordingLogger().log,
        debug: (obj, msg) => {
          if (msg !== "sql") return;
          statements.push(obj);
          cancel.abort();
        },
      };
      const watched = createDb(testDb.url, { log });
      try {
        await assert.rejects(
          createMetrics(watched, { now: () => NOW, log }).query(
            { service: "auth-service", metric: "errors" },
            { signal: cancel.signal },
          ),
          { name: "AbortError" },
        );
      } finally {
        await watched.$client.end();
      }
      // The catalog's two reads, of services and metrics, and no aggregation.
      assert.equal(statements.length, 2);
      assert.doesNotMatch(JSON.stringify(statements), /date_trunc/);
    });

    it("doesn't try a read again once its own call is cancelled, as an MCP client can cancel one", async () => {
      const { log, lines } = recordingLogger();
      const down = unreachableDb(log);
      const failing = createMetrics(down, { log, retryDelayMs: () => 0 });
      try {
        await assert.rejects(
          failing.listServices({ signal: AbortSignal.abort() }),
          (error) => isRetryable(error),
        );
        await assert.rejects(
          failing.query(
            { service: "auth-service", metric: "errors" },
            { signal: AbortSignal.abort() },
          ),
          (error) => isRetryable(error),
        );
      } finally {
        await down.$client.end();
      }
      assert.deepEqual(retries(lines), []);
    });

    it("doesn't try a query the model got wrong again", async () => {
      const { log, lines } = recordingLogger();

      await assert.rejects(
        createMetrics(db(), { log }).query({
          service: "billing",
          metric: "errors",
        }),
        MetricsError,
      );
      assert.deepEqual(retries(lines), []);
    });
  });
});
