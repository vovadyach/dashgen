import type { ApiErrorCode, Chart } from "@dashgen/contracts";
import type { AgChartInstance } from "ag-charts-community";
import {
  Check,
  CircleAlert,
  MessageCircleQuestion,
  Play,
  RotateCcw,
  SearchX,
  Table,
} from "lucide-react";
import { lazy, type ReactNode, Suspense, useId, useState } from "react";

import { formatValue, formatX, xValuesOf } from "../chart/format.ts";
import { chartHeight } from "../chart/legend.ts";
import { summary } from "../chart/summary.ts";
import { DEMO_VIDEO_URL } from "../demo.ts";
import { cn } from "../lib/utils.ts";
import { describeStep } from "../steps.ts";
import type { Pins } from "../pins.ts";
import type {
  Answer as RunAnswer,
  Failure,
  Run,
  SavedChart,
  Shown,
} from "../run.ts";
import { ChartActions } from "./chart-actions.tsx";
import { ChartBoundary } from "./chart-boundary.tsx";
import { DrawingChart } from "./drawing-chart.tsx";
import { ServiceTable } from "./service-table.tsx";
import { Button, buttonVariants } from "./ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card.tsx";

const loadChart = () => import("./chart-view.tsx");
const ChartView = lazy(loadChart);

/** Starts loading the chart code while the agent works, so the chart can draw as soon as it comes. */
export function preloadChart() {
  // A failed download shows when the chart renders, so it's ignored here.
  void loadChart().catch(() => undefined);
}

interface Props {
  run: Exclude<Run, { status: "idle" }>;
  onAsk: (question: string) => void;
  pins: Pins;
  /** DashGen is offline, so nothing here can ask: not the choices, nor Try again. */
  offline: boolean;
}

/** What the question got: the chart, a question back, a refusal, or an error. */
export function Answer({ run, onAsk, pins, offline }: Props) {
  if (run.status === "opened") {
    return (
      <ShownCard
        shown={run.saved}
        onAsk={onAsk}
        pins={pins}
        offline={offline}
      />
    );
  }
  if (run.status === "failed") {
    // The error comes first. The answer before it stays below, labeled so
    // it isn't taken for this question's, and still usable.
    return (
      <div className="space-y-4">
        <Failed
          failure={run.failure}
          onRetry={() => {
            onAsk(run.question);
          }}
          offline={offline}
        />
        {run.previous && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground">
              Your last answer
            </p>
            <ShownCard
              shown={run.previous}
              onAsk={onAsk}
              pins={pins}
              offline={offline}
            />
          </div>
        )}
      </div>
    );
  }
  const working = run.status === "asking" || run.status === "streaming";
  // The latest step, shown in the waiting sign, so a phone sees progress
  // while the steps themselves are below the fold.
  const latest = run.status === "streaming" ? run.steps.at(-1) : undefined;
  const step = latest && describeStep(latest);
  const shown = run.status === "answered" ? run.answer : run.previous;
  if (!shown) return working ? <Waiting step={step} /> : null;
  // While the next question runs, the last answer stays, dimmed and out of
  // reach, so the page doesn't go blank, with the waiting sign over it.
  // Stopping brings it back. A short answer's card, like a question back,
  // stretches to hold the sign. grid-cols-1, so a wide table in the card
  // scrolls in its box rather than widen the grid's column, and the page.
  return (
    <div className="relative">
      <div
        inert={working}
        className={cn(
          "grid grid-cols-1 transition-opacity",
          working && "min-h-48 opacity-40",
        )}
      >
        <ShownCard shown={shown} onAsk={onAsk} pins={pins} offline={offline} />
      </div>
      {working && <WaitingOver step={step} />}
    </div>
  );
}

/** An answer, or a saved chart, which says where its numbers came from. */
function ShownCard({
  shown,
  onAsk,
  pins,
  offline,
}: {
  shown: Shown;
  onAsk: (question: string) => void;
  pins: Pins;
  offline: boolean;
}) {
  return "from" in shown ? (
    <GuardedChartCard chart={shown.chart} saved={shown} pins={pins} />
  ) : (
    <Outcome answer={shown} onAsk={onAsk} pins={pins} offline={offline} />
  );
}

function Outcome({
  answer,
  onAsk,
  pins,
  offline,
}: {
  answer: RunAnswer;
  onAsk: (question: string) => void;
  pins: Pins;
  offline: boolean;
}) {
  switch (answer.outcome) {
    case "chart":
      return <GuardedChartCard chart={answer.chart} pins={pins} />;
    case "clarify":
      return (
        <Choices
          icon={<MessageCircleQuestion aria-hidden />}
          message={answer.message}
          questions={answer.choices}
          onAsk={onAsk}
          offline={offline}
        />
      );
    case "decline":
      return (
        <Choices
          icon={<SearchX aria-hidden />}
          message={answer.message}
          questions={answer.examples}
          hint="Try one of these:"
          onAsk={onAsk}
          offline={offline}
        />
      );
  }
}

function Waiting({ step }: { step?: string | undefined }) {
  return (
    <Card
      aria-busy
      className="min-h-72 items-center justify-center sm:min-h-96"
    >
      <DrawingChart />
      <p className="text-sm text-muted-foreground">
        The chart appears here when the agent is done.
      </p>
      <LatestStep step={step} />
    </Card>
  );
}

/** The latest step, for the eye only: the steps panel already reads each one out. */
function LatestStep({ step }: { step?: string | undefined }) {
  if (!step) return null;
  return (
    <p
      aria-hidden
      className="flex max-w-72 items-start gap-1.5 px-4 text-xs wrap-anywhere text-muted-foreground"
    >
      <Check className="mt-px size-3.5 shrink-0 text-success" />
      {step}
    </p>
  );
}

/**
 * The waiting sign over the last answer, outside its dimmed part, so it
 * stays at full strength. On a small card of its own, so the answer under
 * it doesn't show through the words.
 */
function WaitingOver({ step }: { step?: string | undefined }) {
  // On a phone, at the top of the last answer: its middle is off the screen.
  return (
    <div
      role="status"
      className="absolute inset-0 flex items-start justify-center p-2 pt-6 motion-safe:animate-in motion-safe:fade-in sm:items-center sm:pt-2"
    >
      <div className="flex flex-col items-center gap-3 rounded-xl border bg-card/95 px-6 py-4 text-center">
        <DrawingChart />
        <p className="text-sm text-muted-foreground">
          The new chart appears here when the agent is done.
        </p>
        <LatestStep step={step} />
      </div>
    </div>
  );
}

const X_HEADINGS = { day: "Day (UTC)", hour: "Hour", category: "Service" };
const X_DESCRIPTIONS = {
  day: "Per day, in UTC.",
  hour: "Per hour, in your time zone.",
  category: "One value per service.",
};

const PINNED_AT = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** Where a saved chart's numbers came from, since no run fetched them. */
const savedNote = (saved: SavedChart) => {
  if (saved.from === "link") {
    return "Opened from a link, which carries its own numbers.";
  }
  const pinned = `Pinned ${PINNED_AT.format(new Date(saved.pinnedAt))}`;
  // A chart pinned from a link keeps saying so, since the link's numbers
  // could be anyone's.
  return saved.fromLink
    ? `${pinned}, from a link, which carries its own numbers.`
    : `${pinned}. It keeps the numbers it had then.`;
};

/** Whether a saved chart's numbers came from a link, not from DashGen. */
const fromLink = (saved?: SavedChart) =>
  saved?.from === "link" || (saved?.from === "pin" && saved.fromLink === true);

/**
 * A chart card that, if anything in it fails, like the numbers of a chart
 * crafted for a link, leaves the rest of the page.
 */
function GuardedChartCard(props: Parameters<typeof ChartCard>[0]) {
  return (
    <ChartBoundary fallback={<BrokenChart />} resetKey={props.chart}>
      <ChartCard {...props} />
    </ChartBoundary>
  );
}

/** In place of a chart card that failed. */
function BrokenChart() {
  return (
    <Card role="alert">
      <CardHeader className="flex items-start gap-3">
        <CircleAlert
          className="mt-0.5 size-5 shrink-0 text-destructive"
          aria-hidden
        />
        <div className="space-y-1.5">
          <h2 className="leading-none font-semibold">
            This chart can't be shown
          </h2>
          <p className="text-sm text-muted-foreground">
            Something in its numbers isn't right. If it came from a link, the
            link may be broken.
          </p>
        </div>
      </CardHeader>
    </Card>
  );
}

function ChartCard({
  chart,
  saved,
  pins,
}: {
  chart: Chart;
  saved?: SavedChart;
  pins: Pins;
}) {
  const partial = chart.series.some((s) => s.points.some((p) => p.partial));
  // The drawn chart, once its code has loaded, which can download itself.
  const [drawn, setDrawn] = useState<AgChartInstance | null>(null);
  const [table, setTable] = useState(false);
  const tableId = useId();
  return (
    <Card className="motion-safe:animate-in motion-safe:fade-in">
      <CardHeader>
        <CardTitle className="leading-snug wrap-anywhere">
          <h2>{chart.title}</h2>
        </CardTitle>
        <CardDescription>
          {X_DESCRIPTIONS[chart.x]}
          {partial && " Lighter points have under 24 hours of data."}
          {saved && ` ${savedNote(saved)}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Summary chart={chart} />
        <ChartBoundary
          fallback={<ChartFailed chart={chart} />}
          resetKey={chart}
        >
          <Suspense fallback={<ChartLoading chart={chart} />}>
            <ChartView chart={chart} ref={setDrawn} />
          </Suspense>
        </ChartBoundary>
        <div className="flex flex-wrap items-center gap-2">
          <ChartActions
            chart={chart}
            drawn={drawn}
            pins={pins}
            fromLink={fromLink(saved)}
          />
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            aria-expanded={table}
            aria-controls={tableId}
            onClick={() => {
              setTable(!table);
            }}
          >
            <Table aria-hidden />
            Data table
          </Button>
        </div>
        {/* Built only when open: a month of hours is thousands of cells. */}
        <div id={tableId}>{table && <DataPanel chart={chart} />}</div>
      </CardContent>
    </Card>
  );
}

/**
 * The numbers that sum up the chart, side by side over it, from its own
 * points. They show before the chart's code loads, and even if it fails.
 */
function Summary({ chart }: { chart: Chart }) {
  const stats = summary(chart);
  if (stats.length === 0) return null;
  return (
    // Three columns even for two numbers, so they line up from chart to
    // chart. Each column spans the same three rows, so a label that wraps on
    // a phone keeps the numbers level.
    <dl className="grid grid-cols-3 divide-x">
      {stats.map((stat) => (
        <div
          key={stat.label}
          className="row-span-3 grid min-w-0 grid-rows-subgrid px-3 first:pl-0 last:pr-0 sm:px-5"
        >
          <dt className="text-sm text-muted-foreground">{stat.label}</dt>
          <dd className="mt-0.5 text-xl font-semibold tracking-tight sm:text-2xl">
            {stat.value}
          </dd>
          <dd className="text-xs text-muted-foreground">{stat.note}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Where the chart will be, the chart's height, while its code downloads: a
 * pinned chart or a link can open before it's there.
 */
function ChartLoading({ chart }: { chart: Chart }) {
  const height = chartHeight(chart);
  return (
    <div
      className={cn("flex items-center justify-center", height.className)}
      style={height.style}
    >
      <DrawingChart />
      <p role="status" className="sr-only">
        Loading the chart…
      </p>
    </div>
  );
}

/** Where the chart would be, when its code didn't load. */
function ChartFailed({ chart }: { chart: Chart }) {
  const height = chartHeight(chart);
  return (
    <p
      role="alert"
      className={cn(
        "flex items-center justify-center gap-2 px-6 text-center text-sm text-muted-foreground",
        height.className,
      )}
      style={height.style}
    >
      <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
      The chart couldn't load. Reload the page to try again. Its numbers are
      under Data table, below.
    </p>
  );
}

/**
 * The chart's numbers, under its Data table button: a row per service, then
 * every value, day by day or hour by hour, so no value depends on the canvas
 * (ADR-0012).
 */
function DataPanel({ chart }: { chart: Chart }) {
  // Services side by side need no second table: their rows are every value.
  const overTime = chart.type !== "pie" && chart.x !== "category";
  // Built only when open, as the panel is: a closed one still costs its
  // cells, thousands for a month of hours.
  const [everyValue, setEveryValue] = useState(false);
  return (
    <div className="space-y-3">
      <ServiceTable chart={chart} />
      {overTime && (
        <details
          className="text-sm"
          onToggle={(event) => {
            setEveryValue(event.currentTarget.open);
          }}
        >
          <summary className="w-fit cursor-pointer text-muted-foreground select-none hover:text-foreground">
            {EVERY_VALUE[chart.x]}
          </summary>
          {everyValue && (
            <div className="mt-3">
              <DataTable chart={chart} />
            </div>
          )}
        </details>
      )}
    </div>
  );
}

const EVERY_VALUE = {
  day: "Day by day",
  hour: "Hour by hour",
  category: "Every value",
};

/** The chart's numbers as a table, for screen readers and anyone who wants exact values. */
function DataTable({ chart }: { chart: Chart }) {
  // A row per x value, with each series' point at it.
  type Point = Chart["series"][number]["points"][number];
  const rows = new Map<string, Map<string, Point>>();
  for (const series of chart.series) {
    for (const point of series.points) {
      const row = rows.get(point.x) ?? new Map<string, Point>();
      row.set(series.name, point);
      rows.set(point.x, row);
    }
  }
  const xs = xValuesOf(chart);
  return (
    // relative, like the service table's box, so no label inside widens the page.
    <div className="relative overflow-x-auto text-sm">
      <table className="w-full tabular-nums">
        <caption className="sr-only">{EVERY_VALUE[chart.x]}</caption>
        <thead className="text-muted-foreground">
          <tr className="border-b">
            {/* The day or hour stays on 1 line, so a phone's rows stay short:
                the table scrolls sideways instead. */}
            <th
              scope="col"
              className="py-1.5 pr-4 text-left font-medium whitespace-nowrap"
            >
              {X_HEADINGS[chart.x]}
            </th>
            {chart.series.map((series) => (
              <th
                key={series.name}
                scope="col"
                className="py-1.5 pl-4 text-right font-medium"
              >
                {series.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {xs.map((x) => (
            <tr key={x} className="border-b last:border-0">
              <th
                scope="row"
                className="py-1.5 pr-4 text-left font-normal whitespace-nowrap"
              >
                {formatX(x, chart.x)}
              </th>
              {chart.series.map((series) => {
                const point = rows.get(x)?.get(series.name);
                return (
                  <td
                    key={series.name}
                    className="py-1.5 pl-4 text-right whitespace-nowrap"
                  >
                    {point ? formatValue(point.y, chart.unit) : "–"}
                    {point?.partial && " (partial)"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A message with questions to click, for a question back or a refusal. */
function Choices({
  icon,
  message,
  questions,
  hint,
  onAsk,
  offline,
}: {
  icon: ReactNode;
  message: string;
  questions: string[];
  hint?: string;
  onAsk: (question: string) => void;
  offline: boolean;
}) {
  return (
    <Card className="motion-safe:animate-in motion-safe:fade-in">
      <CardHeader className="flex items-start gap-3 [&_svg]:mt-0.5 [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:text-primary">
        {icon}
        <h2 className="leading-snug font-semibold wrap-anywhere">{message}</h2>
      </CardHeader>
      {questions.length > 0 && (
        <CardContent className="space-y-3">
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
          <div className="flex flex-wrap gap-2">
            {questions.map((question, index) => (
              <Button
                // The model could repeat a question, so its text isn't a unique key.
                key={index}
                variant="outline"
                className="h-auto max-w-full py-2 text-left whitespace-normal wrap-anywhere"
                disabled={offline}
                onClick={() => {
                  onAsk(question);
                }}
              >
                {question}
              </Button>
            ))}
          </div>
        </CardContent>
      )}
    </Card>
  );
}

/** Errors where asking again right away would fail the same way. */
const NO_RETRY: ReadonlySet<string> = new Set([
  "invalid_question",
  "rate_limited",
  "daily_cap",
] satisfies ApiErrorCode[]);

function Failed({
  failure,
  onRetry,
  offline,
}: {
  failure: Failure;
  onRetry: () => void;
  offline: boolean;
}) {
  const retry = !NO_RETRY.has(failure.code);
  return (
    <Card role="alert" className="motion-safe:animate-in motion-safe:fade-in">
      <CardHeader className="flex items-start gap-3">
        <CircleAlert
          className="mt-0.5 size-5 shrink-0 text-destructive"
          aria-hidden
        />
        <div className="space-y-1.5">
          <h2 className="leading-none font-semibold">No answer this time</h2>
          <p className="text-sm text-muted-foreground">{failure.message}</p>
        </div>
      </CardHeader>
      {retry && (
        <CardContent>
          <Button variant="outline" onClick={onRetry} disabled={offline}>
            <RotateCcw aria-hidden />
            Try again
          </Button>
        </CardContent>
      )}
      {/* Today's questions are used up, but the video still shows DashGen answering. */}
      {failure.code === "daily_cap" && (
        <CardContent>
          <a
            href={DEMO_VIDEO_URL}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "outline" })}
          >
            <Play aria-hidden />
            Watch the demo video
          </a>
        </CardContent>
      )}
    </Card>
  );
}
