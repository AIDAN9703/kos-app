import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  ne,
  notLike,
  or,
  sql,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boats,
  customers,
  disputes,
  payments,
  refunds,
  tripBoats,
  tripLines,
  trips,
} from "@/database/schema";
import { tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { RULES } from "@/shared/domain/policy";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { TripStage } from "@/shared/domain/values";
import type { DisputeRow, PaymentRow, RefundRow } from "../payment.types";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export async function getPayment(q: Queryable, id: string): Promise<PaymentRow | null> {
  const [row] = await q.select().from(payments).where(eq(payments.id, id)).limit(1);
  return row ?? null;
}

export async function getPaymentBySession(
  q: Queryable,
  sessionId: string
): Promise<PaymentRow | null> {
  const [row] = await q
    .select()
    .from(payments)
    .where(eq(payments.stripeCheckoutSessionId, sessionId))
    .limit(1);
  return row ?? null;
}

export async function getPaymentByIntent(
  q: Queryable,
  intentId: string
): Promise<PaymentRow | null> {
  const [row] = await q
    .select()
    .from(payments)
    .where(eq(payments.stripePaymentIntentId, intentId))
    .limit(1);
  return row ?? null;
}

/** Oldest first. */
export async function listPaymentsForTrip(q: Queryable, tripId: string): Promise<PaymentRow[]> {
  return q
    .select()
    .from(payments)
    .where(eq(payments.tripId, tripId))
    .orderBy(asc(payments.createdAt), asc(payments.id));
}

/**
 * What the expire-checkouts sweeper settles:
 * - PENDING Stripe payments past checkout_expires_at + 15 minutes. One whose
 *   session was never attached (Stripe failed between the two transactions)
 *   counts from created_at + the hold's 30 minutes.
 * - Hidden Instant Book trips with nothing paid or in flight, 45 minutes
 *   after they were made: their latest payment, to expire and delete.
 */
export async function listStaleCheckouts(
  q: Queryable,
  now: Date
): Promise<{ paymentId: string; tripId: string; sessionId: string | null; hidden: boolean }[]> {
  const graceMs = 15 * MINUTE_MS;
  const staleBefore = new Date(now.getTime() - graceMs);
  const neverAttachedBefore = new Date(
    now.getTime() - graceMs - RULES.checkoutHoldMinutes * MINUTE_MS
  );

  const pending = await q
    .select({
      paymentId: payments.id,
      tripId: payments.tripId,
      sessionId: payments.stripeCheckoutSessionId,
      hidden: trips.hiddenUntilPaid,
    })
    .from(payments)
    .innerJoin(trips, eq(trips.id, payments.tripId))
    .where(
      and(
        eq(payments.state, "PENDING"),
        or(
          lt(payments.checkoutExpiresAt, staleBefore),
          and(isNull(payments.checkoutExpiresAt), lt(payments.createdAt, neverAttachedBefore))
        )
      )
    )
    .orderBy(asc(payments.createdAt));

  const abandoned = await q.execute<{
    payment_id: string;
    trip_id: string;
    session_id: string | null;
  }>(sql`
    SELECT DISTINCT ON (t.id) p.id AS payment_id, t.id AS trip_id, p.stripe_checkout_session_id AS session_id
    FROM ${trips} t
    JOIN ${payments} p ON p.trip_id = t.id
    WHERE t.hidden_until_paid
      AND t.created_at < ${neverAttachedBefore}
      AND NOT EXISTS (
        SELECT 1 FROM ${payments} live
        WHERE live.trip_id = t.id AND live.state IN ('PENDING', 'PROCESSING', 'SUCCEEDED'))
    ORDER BY t.id, p.created_at DESC, p.id DESC`);

  const seen = new Set(pending.map((p) => p.paymentId));
  return [
    ...pending,
    ...abandoned.rows
      .filter((r) => !seen.has(r.payment_id))
      .map((r) => ({
        paymentId: r.payment_id,
        tripId: r.trip_id,
        sessionId: r.session_id,
        hidden: true,
      })),
  ];
}

/** Each refund with the REFUND_CREDIT line that decides it (0 when none), oldest first. */
export async function listRefundsForTrip(
  q: Queryable,
  tripId: string
): Promise<(RefundRow & { creditCents: number })[]> {
  const rows = await q
    .select({ refund: refunds, lineCents: tripLines.amountCents })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .leftJoin(
      tripLines,
      and(eq(tripLines.refundId, refunds.id), eq(tripLines.kind, "REFUND_CREDIT"))
    )
    .where(eq(payments.tripId, tripId))
    .orderBy(asc(refunds.createdAt), asc(refunds.id));
  // The line is the credit as a price change (≤ 0); the credit is its size.
  return rows.map((r) => ({ ...r.refund, creditCents: r.lineCents ? -r.lineCents : 0 }));
}

export async function listDisputesForTrip(q: Queryable, tripId: string): Promise<DisputeRow[]> {
  const rows = await q
    .select({ dispute: disputes })
    .from(disputes)
    .innerJoin(payments, eq(payments.id, disputes.paymentId))
    .where(eq(payments.tripId, tripId))
    .orderBy(asc(disputes.openedAt), asc(disputes.id));
  return rows.map((r) => r.dispute);
}

/** At most this many of each kind per daily run; the newest come first. */
const RECONCILE_BATCH = 100;
/** A refund this young may still be in its own refundPaymentFlow. */
const REFUND_RETRY_AFTER_MS = 15 * MINUTE_MS;

/**
 * What the daily reconcile catches up on (4.10):
 * - missingFees: Stripe payments that succeeded without their charge, fee or
 *   method type (payment ids)
 * - staleProcessing: bank debits still PROCESSING after 7 days (payment ids)
 * - pendingRefunds: refunds this app made (they carry its idempotency key)
 *   still PENDING with no Stripe id (refund ids). A migrated or Dashboard
 *   refund has no key and is never sent again from here: re-sending one could
 *   pay back money that already went back, or that staff chose not to.
 * - legacyDisputes: the payment intents of payments with a `legacy:` dispute
 * - openDisputes: the Stripe ids of the other OPEN disputes
 */
export async function listReconcileWork(
  q: Queryable,
  now: Date
): Promise<{
  missingFees: string[];
  staleProcessing: string[];
  pendingRefunds: string[];
  legacyDisputes: string[];
  openDisputes: string[];
}> {
  const missingFees = await q
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.state, "SUCCEEDED"),
        inArray(payments.method, ["CARD", "BANK_DEBIT", "BNPL"]),
        sql`${payments.stripePaymentIntentId} IS NOT NULL`,
        or(
          isNull(payments.stripeChargeId),
          isNull(payments.stripeFeeCents),
          isNull(payments.stripeMethodType)
        )
      )
    )
    .orderBy(desc(payments.receivedAt))
    .limit(RECONCILE_BATCH);

  const staleProcessing = await q
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.state, "PROCESSING"),
        lt(payments.updatedAt, new Date(now.getTime() - RULES.processingStaleDays * DAY_MS))
      )
    )
    .orderBy(asc(payments.updatedAt))
    .limit(RECONCILE_BATCH);

  const pendingRefunds = await q
    .select({ id: refunds.id })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(
      and(
        eq(refunds.status, "PENDING"),
        eq(refunds.kind, "REFUND"),
        isNull(refunds.stripeRefundId),
        isNotNull(refunds.idempotencyKey),
        sql`${payments.stripePaymentIntentId} IS NOT NULL`,
        lt(refunds.createdAt, new Date(now.getTime() - REFUND_RETRY_AFTER_MS))
      )
    )
    .orderBy(asc(refunds.createdAt))
    .limit(RECONCILE_BATCH);

  const legacyDisputes = await q
    .selectDistinct({ intent: payments.stripePaymentIntentId })
    .from(disputes)
    .innerJoin(payments, eq(payments.id, disputes.paymentId))
    .where(
      and(
        like(disputes.stripeDisputeId, "legacy:%"),
        sql`${payments.stripePaymentIntentId} IS NOT NULL`
      )
    )
    .limit(RECONCILE_BATCH);

  const openDisputes = await q
    .select({ id: disputes.stripeDisputeId })
    .from(disputes)
    .where(and(eq(disputes.status, "OPEN"), notLike(disputes.stripeDisputeId, "legacy:%")))
    .orderBy(asc(disputes.openedAt))
    .limit(RECONCILE_BATCH);

  return {
    missingFees: missingFees.map((r) => r.id),
    staleProcessing: staleProcessing.map((r) => r.id),
    pendingRefunds: pendingRefunds.map((r) => r.id),
    legacyDisputes: legacyDisputes.flatMap((r) => (r.intent ? [r.intent] : [])),
    openDisputes: openDisputes.map((r) => r.id),
  };
}

/** What a checkout, a receipt or an alert says about a trip. */
export interface PaymentTripContext {
  tripId: string;
  tripRef: string;
  stage: TripStage;
  hiddenUntilPaid: boolean;
  depositBps: number;
  /** The trip's IANA zone (tripTimezoneSql): the one reserveIfPaid and the money facts use. */
  timezone: string;
  customer: {
    id: string;
    name: string;
    email: string | null;
    userId: string | null;
    stripeCustomerId: string | null;
  };
  /** Active boats, by start. */
  boats: { name: string; startsAt: Date }[];
}

export async function getPaymentTripContext(
  q: Queryable,
  tripId: string
): Promise<PaymentTripContext | null> {
  const [row] = await q
    .select({
      tripId: trips.id,
      number: trips.number,
      stage: trips.stage,
      hiddenUntilPaid: trips.hiddenUntilPaid,
      depositBps: trips.depositBps,
      timezone: tripTimezoneSql,
      customerId: customers.id,
      customerName: customers.name,
      customerEmail: customers.email,
      customerUserId: customers.userId,
      stripeCustomerId: customers.stripeCustomerId,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!row) return null;

  const boatRows = await q
    .select({ name: boats.name, startsAt: tripBoats.startsAt })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(and(eq(tripBoats.tripId, tripId), isNull(tripBoats.removedAt)))
    .orderBy(asc(tripBoats.startsAt), asc(tripBoats.sortOrder), asc(tripBoats.id));

  return {
    tripId: row.tripId,
    tripRef: formatTripRef(row.number),
    stage: row.stage,
    hiddenUntilPaid: row.hiddenUntilPaid,
    depositBps: row.depositBps,
    timezone: row.timezone,
    customer: {
      id: row.customerId,
      name: row.customerName,
      email: row.customerEmail,
      userId: row.customerUserId,
      stripeCustomerId: row.stripeCustomerId,
    },
    boats: boatRows,
  };
}

export async function getRefund(q: Queryable, id: string): Promise<RefundRow | null> {
  const [row] = await q.select().from(refunds).where(eq(refunds.id, id)).limit(1);
  return row ?? null;
}

/** The refund's REFUND_CREDIT line as a credit (0 … its amount); 0 when there is none. */
export async function getRefundCreditCents(q: Queryable, refundId: string): Promise<number> {
  const [row] = await q
    .select({ amountCents: tripLines.amountCents })
    .from(tripLines)
    .where(and(eq(tripLines.refundId, refundId), eq(tripLines.kind, "REFUND_CREDIT")))
    .limit(1);
  return row ? -row.amountCents : 0;
}

/** The payment's open checkouts other than this one: the trip's other PENDING Stripe rows. */
export async function listOtherPendingCheckouts(
  q: Queryable,
  tripId: string,
  exceptPaymentId: string
): Promise<PaymentRow[]> {
  return q
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.tripId, tripId),
        eq(payments.state, "PENDING"),
        ne(payments.id, exceptPaymentId)
      )
    );
}
