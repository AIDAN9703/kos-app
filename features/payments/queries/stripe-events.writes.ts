import { eq, sql } from "drizzle-orm";
import type Stripe from "stripe";
import type { Tx } from "@/database/client";
import { stripeEvents } from "@/database/schema";

/**
 * The stripe_event log: one row per Stripe event id, so a delivery Stripe
 * repeats or retries is handled once (moved from stripe-event.service.ts).
 * Each call is its own short transaction (inTransaction): the claim commits
 * before the event is handled, so a crashed delivery leaves a claim that a
 * retry can take over.
 */

/** A claim older than this belongs to a delivery that crashed or timed out. */
const STALE_CLAIM = sql`now() - interval '5 minutes'`;

/** Claims the event for processing: "claimed" means this delivery handles it. */
export async function claimStripeEvent(
  tx: Tx,
  e: Stripe.Event
): Promise<"claimed" | "already_processed" | "in_progress"> {
  const [claimed] = await tx
    .insert(stripeEvents)
    .values({
      id: e.id,
      type: e.type,
      livemode: e.livemode,
      stripeCreatedAt: new Date(e.created * 1000),
      claimedAt: sql`now()`,
    })
    .onConflictDoUpdate({
      target: stripeEvents.id,
      set: { attempts: sql`${stripeEvents.attempts} + 1`, claimedAt: sql`now()` },
      setWhere: sql`${stripeEvents.processedAt} IS NULL AND (${stripeEvents.claimedAt} IS NULL OR ${stripeEvents.claimedAt} < ${STALE_CLAIM})`,
    })
    .returning({ id: stripeEvents.id });
  if (claimed) return "claimed";

  const [existing] = await tx
    .select({ processedAt: stripeEvents.processedAt })
    .from(stripeEvents)
    .where(eq(stripeEvents.id, e.id))
    .limit(1);
  return existing?.processedAt ? "already_processed" : "in_progress";
}

export async function markStripeEventProcessed(tx: Tx, id: string): Promise<void> {
  await tx
    .update(stripeEvents)
    .set({ processedAt: sql`now()`, claimedAt: null, lastError: null })
    .where(eq(stripeEvents.id, id));
}

/** Releases the claim so Stripe's retry can try again, keeping the reason. */
export async function markStripeEventFailed(tx: Tx, id: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  await tx
    .update(stripeEvents)
    .set({ claimedAt: null, lastError: message.slice(0, 2000) })
    .where(eq(stripeEvents.id, id));
}

/** Logs an event we deliberately don't act on (the other mode's), as handled. */
export async function markStripeEventIgnored(
  tx: Tx,
  e: Stripe.Event,
  reason: string
): Promise<void> {
  await tx
    .insert(stripeEvents)
    .values({
      id: e.id,
      type: e.type,
      livemode: e.livemode,
      stripeCreatedAt: new Date(e.created * 1000),
      processedAt: sql`now()`,
      lastError: reason,
    })
    .onConflictDoNothing();
}
