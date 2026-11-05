import { describe, expect, it } from "vitest";
import { jobRuns } from "@/database/schema";
import { latestJobRuns } from "@/features/jobs/queries/job-runs.reads";
import { jobHealth } from "@/features/reports/queries/needs-you.reads";
import { db } from "@/database/client";
import { inTransaction } from "@/shared/lib/use-case";
import { unique } from "./setup";

const MINUTE_MS = 60_000;

/**
 * A failed job run reaches Needs you even when a later cron call was skipped
 * (claimJobRun records a skipped run, finished at once, while the real one
 * is still going), and Settings > Automations agrees: both read latestJobRuns.
 */
describe("jobHealth's failed runs", () => {
  it("passes over a skipped run newer than a failed one, and clears once a later run is good", async () => {
    const job = unique("job");
    const now = new Date();
    const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE_MS);

    // Run A starts, a second call is skipped while A runs, then A finishes and fails.
    const [failed] = await inTransaction((tx) =>
      tx
        .insert(jobRuns)
        .values({
          job,
          startedAt: ago(120),
          finishedAt: ago(60),
          ok: false,
          error: "stripe-reconcile: Stripe is down",
          result: { steps: { "stripe-reconcile": { error: "Stripe is down" } } },
        })
        .returning({ id: jobRuns.id })
    );
    await inTransaction((tx) =>
      tx.insert(jobRuns).values({
        job,
        startedAt: ago(90),
        finishedAt: ago(90),
        ok: true,
        result: { skipped: "already_running", runningId: failed.id },
      })
    );

    const latest = (await latestJobRuns(db)).find((r) => r.job === job);
    expect(latest?.id).toBe(failed.id);
    const ours = (await jobHealth(db, now, false)).failed.filter((r) => r.job === job);
    expect(ours).toEqual([
      { runId: failed.id, job, startedAt: ago(120), failedSteps: ["stripe-reconcile"] },
    ]);

    // The next real run goes through: nothing failed any more.
    await inTransaction((tx) =>
      tx.insert(jobRuns).values({
        job,
        startedAt: ago(30),
        finishedAt: ago(29),
        ok: true,
        result: { steps: { "stripe-reconcile": { ok: true, counts: {} } } },
      })
    );
    expect((await jobHealth(db, now, false)).failed.filter((r) => r.job === job)).toEqual([]);
  });
});
