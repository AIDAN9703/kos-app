import { db } from "@/database/client";
import type { JobResult } from "@/features/jobs/job.types";
import { listStaleCheckouts } from "@/features/payments/queries/payments.reads";
import { expireSessions, retrieveSessionForFulfill } from "@/features/payments/stripe/checkout";
import { cronActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { expireCheckout } from "./expire-checkout";
import { fulfillCheckoutFlow } from "./fulfill-checkout.flow";

const ACTOR = cronActor("expire-checkouts");

/**
 * Job expire-checkouts: asks Stripe about each stale session; complete → fulfill, otherwise expire.
 * A session still open at Stripe is expired there first, so it can't be paid
 * after its row is cancelled. A row with no session is expired directly.
 * Each checkout is settled on its own: one failing never stops the others.
 */
export async function expireStaleCheckoutsFlow(now: Date): Promise<JobResult> {
  const stale = await listStaleCheckouts(db, now);
  const counts = { stale: stale.length, fulfilled: 0, expired: 0, tripsDeleted: 0, failed: 0 };
  const notes: string[] = [];

  for (const row of stale) {
    try {
      if (row.sessionId) {
        const session = await retrieveSessionForFulfill(row.sessionId);
        if (session.status === "complete") {
          await fulfillCheckoutFlow(session, "sweeper");
          counts.fulfilled += 1;
          continue;
        }
        if (session.status === "open") await expireSessions([row.sessionId]);
      }
      const { tripDeleted } = await runUseCase(
        expireCheckout,
        { paymentId: row.paymentId },
        ACTOR,
        { now }
      );
      counts.expired += 1;
      if (tripDeleted) counts.tripsDeleted += 1;
    } catch (error) {
      counts.failed += 1;
      notes.push(`${row.paymentId}: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`[expire-checkouts] Payment ${row.paymentId}:`, error);
    }
  }
  return { ok: counts.failed === 0, counts, ...(notes.length > 0 ? { notes } : {}) };
}
