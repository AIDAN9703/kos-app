import { boolean, index, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { pk, ts } from "../columns";

/** One row per scheduled job run: when it ran, and how it went. */
export const jobRuns = pgTable("job_run", {
  id: pk(),
  job: text("job").notNull(),
  startedAt: ts("started_at").defaultNow().notNull(),
  finishedAt: ts("finished_at"),
  ok: boolean("ok"),
  result: jsonb("result"),
  error: text("error"),
}, (t) => [index("job_run_job_idx").on(t.job, t.startedAt)]);
