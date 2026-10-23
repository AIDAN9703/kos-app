import { db } from "@/database/client";
import type { JobResult } from "@/features/jobs/job.types";
import { systemActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { marketingStatus, maskEmail } from "./domain/lists";
import { marketingIsProduction } from "./marketing.config";
import { pendingForResend } from "./queries/contacts.reads";
import { pushContact, ResendCallError } from "./resend-marketing.service";
import { recordResendSync } from "./use-cases";

const ACTOR = systemActor("resend-sync");

/** The marketing-sync job's share of a run: the cron route allows 300 seconds. */
const DEFAULT_LIMIT = 1000;
const TIME_BUDGET_MS = 240_000;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Pushes customer consent changes to Resend (`resend_synced_at IS NULL`), up
 * to `limit` of them, unsubscribes first, then the oldest change, one
 * transaction each. Nothing is added automatically: only customers on the
 * marketing list (consent given, or an unsubscribe) are pushed, and an
 * unsubscribed one only to a contact Resend already has. Outside production
 * only …@resend.dev addresses go.
 *
 * Resend has the last word on unsubscribes KOS didn't see: a subscribed
 * customer Resend shows unsubscribed is unsubscribed here too
 * (recordResendSync), unless they agreed again after an unsubscribe KOS
 * recorded (the read's `reconsented`).
 *
 * A contact Resend refuses (a 4xx) is counted, noted and left waiting; the
 * rest carry on. A rate limit or an outage stops the run: the next one picks
 * up where it left off. Safe to repeat. This is the marketing-sync job's step.
 */
export async function syncCustomersToResendFlow(limit: number = DEFAULT_LIMIT): Promise<JobResult> {
  return (await syncResendSliceFlow({ limit })).result;
}

/**
 * One slice of the sync ("Sync to Resend" calls it until nothing is left).
 * `skipIds` are the contacts Resend refused earlier in the same round, so
 * they don't fill every slice; `failedIds` are this slice's refusals.
 */
export async function syncResendSliceFlow(o: {
  limit: number;
  skipIds?: readonly string[];
}): Promise<{ result: JobResult; failedIds: string[] }> {
  const stopAt = Date.now() + TIME_BUDGET_MS;
  const rows = await pendingForResend(db, {
    limit: o.limit,
    testAddressesOnly: !marketingIsProduction(),
    skipIds: o.skipIds,
  });
  const counts = {
    waiting: rows.length,
    pushed: 0,
    unsubscribedInResend: 0,
    changedMeanwhile: 0,
    failed: 0,
    left: 0,
  };
  const notes: string[] = [];
  const failedIds: string[] = [];
  let stopped = false;

  for (const [i, row] of rows.entries()) {
    if (Date.now() >= stopAt) {
      counts.left = rows.length - i;
      notes.push("Stopped for time; the next sync carries on.");
      break;
    }
    const subscribed = marketingStatus(row) === "SUBSCRIBED";
    try {
      const outcome = await pushContact({
        email: row.email,
        name: row.name,
        source: row.source,
        subscribed,
        resendContactId: row.resendContactId,
        reconsented: subscribed && row.reconsented,
      });
      const { synced } = await runUseCase(
        recordResendSync,
        {
          customerId: row.id,
          readUpdatedAt: row.updatedAt,
          resendContactId: outcome.resendContactId,
          unsubscribedInResend: outcome.unsubscribedInResend,
        },
        ACTOR
      );
      if (!synced) counts.changedMeanwhile += 1;
      else if (outcome.unsubscribedInResend) counts.unsubscribedInResend += 1;
      else counts.pushed += 1;
    } catch (error) {
      if (error instanceof ResendCallError && !error.retryable) {
        counts.failed += 1;
        failedIds.push(row.id);
        notes.push(`${maskEmail(row.email)}: ${error.message}`);
        continue;
      }
      counts.failed += 1;
      counts.left = rows.length - i - 1;
      notes.push(`Stopped at ${maskEmail(row.email)}: ${messageOf(error)}`);
      stopped = true;
      break;
    }
  }

  return {
    result: {
      ok: counts.failed === 0 && !stopped,
      counts,
      ...(notes.length > 0 ? { notes } : {}),
    },
    failedIds,
  };
}
