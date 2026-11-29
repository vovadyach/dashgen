// The questions the e2e tests ask, and what the backend's fake model answers
// to each (backend/test/e2e/model.ts). Its tools run for real, on the sample
// data, so a chart's numbers come from the database, as they do on AWS.

/** Answered with a line chart of payments-service's errors. */
export const CHART_QUESTION = "Show errors for payments-service this week";
export const CHART_TITLE = "Errors per day, payments-service, last 7 days";

/** Answered with a question back, whose first choice is CHART_QUESTION. */
export const VAGUE_QUESTION = "Show errors for my service";
export const CLARIFY_MESSAGE = "Which service do you mean?";
export const CLARIFY_CHOICES = [
  CHART_QUESTION,
  "Show errors for checkout-api this week",
];

/** Declined, since it isn't about the metrics. */
export const JUNK_QUESTION = "asda";
export const DECLINE_REASON =
  "DashGen only charts these services' errors and latency.";

/** The model fails on this one, so the run ends with an error. */
export const FAILING_QUESTION = "Show errors while the model is down";
