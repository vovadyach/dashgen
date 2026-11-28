// `npm run cost`: each UTC day's questions, what they cost and how long they
// took, from the runs table (docs/runbooks/costs.md). On AWS, make aws-cost
// runs it in the session, for the session's own runs.
import { loadDatabaseUrl } from "../config.ts";
import { withDatabase } from "../db.ts";
import { costReport, formatCosts } from "../runs/index.ts";
import { scriptDbOptions } from "./options.ts";

const report = await withDatabase(
  loadDatabaseUrl().reveal(),
  (db) => costReport(db, { log: scriptDbOptions.log }),
  scriptDbOptions,
);
console.log(formatCosts(report));
