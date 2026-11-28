import { count, desc, sql } from "drizzle-orm";

import { type Db, type RetryOptions, retryOnce } from "../db.ts";
import { runs } from "./schema.ts";

/**
 * Some runs, the questions that reached the agent: how many, what they cost,
 * and how long they took, in whole milliseconds. Half took up to the median,
 * and 95 in 100 up to p95.
 */
export interface Costs {
  questions: number;
  costUsd: number;
  medianMs: number;
  p95Ms: number;
}

/** A UTC day's runs. */
export interface DayCost extends Costs {
  /** Like 2026-11-02. */
  day: string;
}

/** Each UTC day's runs, newest first, and all of them together. */
export interface CostReport {
  days: DayCost[];
  /** Undefined when there are no runs yet. */
  total: Costs | undefined;
}

/**
 * The runs table's days and their total, from one query, so they always
 * agree: a total's median and p95 can't be worked out from the days'. A read,
 * so it gets the database retry.
 */
export async function costReport(
  db: Db,
  options?: RetryOptions,
): Promise<CostReport> {
  const day = sql<
    string | null
  >`to_char(${runs.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  // Postgres interpolates between the two runs on either side of a
  // percentile, so each is rounded to whole milliseconds, as latency_ms is.
  const medianMs = sql<number>`coalesce(round(percentile_cont(0.5) within group (order by ${runs.latencyMs})), 0)`;
  const p95Ms = sql<number>`coalesce(round(percentile_cont(0.95) within group (order by ${runs.latencyMs})), 0)`;
  const rows = await retryOnce(
    async () =>
      db
        .select({
          day,
          questions: count(),
          costUsd: sql<number>`coalesce(sum(${runs.costUsd}), 0)`.mapWith(
            Number,
          ),
          medianMs: medianMs.mapWith(Number),
          p95Ms: p95Ms.mapWith(Number),
        })
        .from(runs)
        // Each day, then all the runs together, in a row whose day is null.
        // That row comes even from an empty table, with 0 questions.
        .groupBy(sql`grouping sets ((${day}), ())`)
        .orderBy(desc(day)),
    options,
  );

  const days: DayCost[] = [];
  let total: Costs | undefined;
  for (const { day: date, ...costs } of rows) {
    if (date !== null) days.push({ day: date, ...costs });
    else if (costs.questions > 0) total = costs;
  }
  return { days, total };
}

// To the hundredth of a cent: a question costs about one cent.
const usd = (amount: number) => `$${amount.toFixed(4)}`;
// To the tenth of a second.
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const HEADER = [
  "Day (UTC)",
  "Questions",
  "Cost",
  "Per question",
  "Median",
  "p95",
];

/** The report as a table for the terminal, with the total under the days. */
export function formatCosts({ days, total }: CostReport): string {
  if (!total) return "No runs yet.";
  const row = (label: string, costs: Costs) => [
    label,
    String(costs.questions),
    usd(costs.costUsd),
    usd(costs.costUsd / costs.questions),
    seconds(costs.medianMs),
    seconds(costs.p95Ms),
  ];
  const rows = [HEADER, ...days.map((d) => row(d.day, d)), row("Total", total)];
  const widths = HEADER.map((_, column) =>
    Math.max(...rows.map((cells) => (cells[column] ?? "").length)),
  );
  // The day on the left, and the numbers lined up on the right.
  return rows
    .map((cells) =>
      cells
        .map((cell, column) =>
          column === 0
            ? cell.padEnd(widths[column] ?? 0)
            : cell.padStart(widths[column] ?? 0),
        )
        .join("   "),
    )
    .join("\n");
}
