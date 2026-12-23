import { and, asc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { disputes, offers, payments, refunds, tripLines, trips } from "@/database/schema";
import type {
  CheckoutOption,
  ManualPaymentMethod,
  PaymentMethod,
  RefundStatus,
} from "@/shared/domain/values";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { DisputeRow, PaymentRow, StripeFacts } from "../payment.types";

/** FOR UPDATE (lock order step 3, after the trip). AccessDenied 404 when it isn't there. */
export async function lockPayment(tx: Tx, id: string): Promise<PaymentRow> {
  const [row] = await tx.select().from(payments).where(eq(payments.id, id)).for("update");
  if (!row) throw new AccessDenied("That payment wasn't found.", 404);
  return row;
}

/**
 * The open checkout's row, before Stripe is called. stripeCustomerId may be
 * null for Instant Book, whose customer is only made inside the transaction
 * that inserts it (its Stripe customer is created right after). createdAt is
 * ctx.now: settling judges "needed to reserve" on the day the checkout opened,
 * and the sweeper ages the row, both on the use cases' clock.
 */
export async function insertPendingStripePayment(
  tx: Tx,
  r: {
    tripId: string;
    amountCents: number;
    option: CheckoutOption;
    stripeCustomerId: string | null;
    createdAt: Date;
  }
): Promise<{ id: string }> {
  const [row] = await tx
    .insert(payments)
    .values({
      tripId: r.tripId,
      amountCents: r.amountCents,
      state: "PENDING",
      checkoutOption: r.option,
      stripeCustomerId: r.stripeCustomerId,
      createdAt: r.createdAt,
    })
    .returning({ id: payments.id });
  return row;
}

export async function attachSession(
  tx: Tx,
  paymentId: string,
  s: { sessionId: string; url: string; expiresAt: Date }
): Promise<void> {
  await tx
    .update(payments)
    .set({
      stripeCheckoutSessionId: s.sessionId,
      stripeCheckoutUrl: s.url,
      checkoutExpiresAt: s.expiresAt,
      updatedAt: sql`now()`,
    })
    .where(eq(payments.id, paymentId));
}

/**
 * A checkout's outcome, written once:
 * - processing: PENDING or CANCELLED → PROCESSING, method BANK_DEBIT
 * - paid: PENDING, PROCESSING, CANCELLED or FAILED → SUCCEEDED, with Stripe's
 *   facts. A cancelled checkout the guest paid anyway is real money, and so is
 *   a debit that Stripe reports paid after reporting it failed.
 * The amount becomes what Stripe took. changed is false when nothing moved.
 */
export async function settleStripePayment(
  tx: Tx,
  paymentId: string,
  f: StripeFacts
): Promise<{ changed: boolean }> {
  if (f.outcome === "failed") return { changed: false };
  const stripeIds = {
    ...(f.amountCents > 0 ? { amountCents: f.amountCents } : {}),
    ...(f.paymentIntentId ? { stripePaymentIntentId: f.paymentIntentId } : {}),
    ...(f.chargeId ? { stripeChargeId: f.chargeId } : {}),
    ...(f.stripeMethodType ? { stripeMethodType: f.stripeMethodType } : {}),
  };
  const moved =
    f.outcome === "processing"
      ? await tx
          .update(payments)
          .set({ ...stripeIds, state: "PROCESSING", method: "BANK_DEBIT", updatedAt: sql`now()` })
          .where(and(eq(payments.id, paymentId), inArray(payments.state, ["PENDING", "CANCELLED"])))
          .returning({ id: payments.id })
      : await tx
          .update(payments)
          .set({
            ...stripeIds,
            state: "SUCCEEDED",
            method: f.method,
            stripeFeeCents: f.stripeFeeCents,
            receivedAt: f.receivedAt,
            updatedAt: sql`now()`,
          })
          .where(
            and(
              eq(payments.id, paymentId),
              inArray(payments.state, ["PENDING", "PROCESSING", "CANCELLED", "FAILED"])
            )
          )
          .returning({ id: payments.id });
  return { changed: moved.length > 0 };
}

/** FAILED from PENDING or PROCESSING; CANCELLED from PENDING. */
export async function closePayment(
  tx: Tx,
  paymentId: string,
  state: "FAILED" | "CANCELLED"
): Promise<{ changed: boolean }> {
  const from: PaymentRow["state"][] = state === "FAILED" ? ["PENDING", "PROCESSING"] : ["PENDING"];
  const moved = await tx
    .update(payments)
    .set({ state, updatedAt: sql`now()` })
    .where(and(eq(payments.id, paymentId), inArray(payments.state, from)))
    .returning({ id: payments.id });
  return { changed: moved.length > 0 };
}

/**
 * The trip's PENDING checkouts become CANCELLED. Returns their session ids, to expire after commit.
 */
export async function cancelOpenCheckouts(tx: Tx, tripId: string): Promise<string[]> {
  const rows = await tx
    .update(payments)
    .set({ state: "CANCELLED", updatedAt: sql`now()` })
    .where(and(eq(payments.tripId, tripId), eq(payments.state, "PENDING")))
    .returning({ sessionId: payments.stripeCheckoutSessionId });
  return rows.flatMap((r) => (r.sessionId ? [r.sessionId] : []));
}

/**
 * The PENDING checkouts of this guest's other quotes with this code become CANCELLED; for a
 * first-booking offer, those with any first-booking code. Returns the session ids to close after
 * commit: theirs, and those of ones cancelled earlier whose time isn't up, since Stripe may not
 * have closed them then. Null, with nothing done, when this checkout isn't PENDING itself.
 *
 * This checkout's row and theirs are locked in one statement, in id order: two of the guest's
 * checkouts opening at once, on two first-booking codes too, wait for each other and never
 * deadlock. Their trips aren't locked: a payment being recorded on one holds its row, and a row it
 * has settled is no longer PENDING.
 */
export async function cancelCheckoutsWithCode(
  tx: Tx,
  o: {
    paymentId: string;
    tripId: string;
    customerId: string;
    offerId: string;
    firstBooking: boolean;
    now: Date;
  }
): Promise<string[] | null> {
  const theirs = tx
    .select({ id: trips.id })
    .from(trips)
    .innerJoin(offers, eq(offers.id, trips.offerId))
    .where(
      and(
        eq(trips.customerId, o.customerId),
        ne(trips.id, o.tripId),
        eq(trips.stage, "QUOTED"),
        o.firstBooking ? eq(offers.openTo, "FIRST_BOOKING") : eq(offers.id, o.offerId)
      )
    );
  const open = await tx
    .select({ id: payments.id, state: payments.state })
    .from(payments)
    .where(
      or(
        eq(payments.id, o.paymentId),
        and(eq(payments.state, "PENDING"), inArray(payments.tripId, theirs))
      )
    )
    .orderBy(asc(payments.id))
    .for("update");
  if (open.find((p) => p.id === o.paymentId)?.state !== "PENDING") return null;
  const others = open.map((p) => p.id).filter((id) => id !== o.paymentId);
  await tx
    .update(payments)
    .set({ state: "CANCELLED", updatedAt: sql`now()` })
    .where(inArray(payments.id, others));
  const closed = await tx
    .select({ sessionId: payments.stripeCheckoutSessionId })
    .from(payments)
    .where(
      or(
        inArray(payments.id, others),
        and(
          eq(payments.state, "CANCELLED"),
          gt(payments.checkoutExpiresAt, o.now),
          inArray(payments.tripId, theirs)
        )
      )
    );
  return closed.flatMap((r) => (r.sessionId ? [r.sessionId] : []));
}

/**
 * ON CONFLICT (idempotency_key) DO NOTHING: created is false for a double
 * click. A key reused for another trip is a ConflictError. createdAt is
 * ctx.now (section 2, rule 7).
 */
export async function insertManualPayment(
  tx: Tx,
  r: {
    tripId: string;
    amountCents: number;
    method: ManualPaymentMethod;
    receivedAt: Date;
    reference: string | null;
    note: string | null;
    recordedByUserId: string;
    idempotencyKey: string;
    createdAt: Date;
  }
): Promise<{ id: string; created: boolean }> {
  const [inserted] = await tx
    .insert(payments)
    .values({
      tripId: r.tripId,
      amountCents: r.amountCents,
      state: "SUCCEEDED",
      method: r.method,
      receivedAt: r.receivedAt,
      reference: r.reference,
      note: r.note,
      recordedByUserId: r.recordedByUserId,
      idempotencyKey: r.idempotencyKey,
      createdAt: r.createdAt,
    })
    .onConflictDoNothing({ target: payments.idempotencyKey })
    .returning({ id: payments.id });
  if (inserted) return { id: inserted.id, created: true };
  const [existing] = await tx
    .select({ id: payments.id, tripId: payments.tripId })
    .from(payments)
    .where(eq(payments.idempotencyKey, r.idempotencyKey));
  if (!existing || existing.tripId !== r.tripId) {
    throw new ConflictError(
      "That form was already used for another payment. Reload and try again."
    );
  }
  return { id: existing.id, created: false };
}

/** Stripe-owned facts: the one allowed edit of a succeeded payment. Only the given fields change. */
export async function setStripeEnrichment(
  tx: Tx,
  paymentId: string,
  e: {
    stripeFeeCents?: number;
    stripeChargeId?: string;
    stripeMethodType?: string;
    method?: PaymentMethod;
  }
): Promise<void> {
  const patch = Object.fromEntries(
    Object.entries(e).filter(([, value]) => value !== undefined)
  ) as typeof e;
  if (Object.keys(patch).length === 0) return;
  await tx
    .update(payments)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(payments.id, paymentId));
}

/** ON CONFLICT (idempotency_key): created is false when the key was used before. */
export async function insertRefund(
  tx: Tx,
  r: typeof refunds.$inferInsert
): Promise<{ id: string; created: boolean }> {
  const [inserted] = await tx
    .insert(refunds)
    .values(r)
    .onConflictDoNothing({ target: refunds.idempotencyKey })
    .returning({ id: refunds.id });
  if (inserted) return { id: inserted.id, created: true };
  if (!r.idempotencyKey) throw new Error("insertRefund: the insert returned no row");
  const [existing] = await tx
    .select({ id: refunds.id, paymentId: refunds.paymentId })
    .from(refunds)
    .where(eq(refunds.idempotencyKey, r.idempotencyKey));
  if (!existing || existing.paymentId !== r.paymentId) {
    throw new ConflictError("That form was already used for another refund. Reload and try again.");
  }
  return { id: existing.id, created: false };
}

/** Forward only: PENDING → SUCCEEDED → FAILED or CANCELLED. */
const REFUND_RANK: Record<RefundStatus, number> = {
  PENDING: 0,
  SUCCEEDED: 1,
  FAILED: 2,
  CANCELLED: 2,
};
const isLive = (s: RefundStatus) => s === "PENDING" || s === "SUCCEEDED";

/**
 * One of Stripe's refunds, matched by stripe_refund_id, else by our refund
 * id (its metadata.refund_id, when that refund is this payment's). Status
 * only moves forward, so a stale list can't undo a newer one. A refund we
 * have no row for was made in the Stripe Dashboard: it is inserted needing
 * review, decided by nobody. live is whether the row (now) gives money back;
 * previousStatus is the row's status before this call (null when created).
 */
export async function upsertStripeRefund(
  tx: Tx,
  r: {
    stripeRefundId: string;
    refundRowId: string | null;
    paymentId: string;
    amountCents: number;
    status: RefundStatus;
    refundedAt: Date | null;
  }
): Promise<{
  id: string;
  created: boolean;
  statusChanged: boolean;
  live: boolean;
  previousStatus: RefundStatus | null;
}> {
  const [byStripeId] = await tx
    .select()
    .from(refunds)
    .where(eq(refunds.stripeRefundId, r.stripeRefundId))
    .for("update");
  const [byOurId] =
    byStripeId || !r.refundRowId
      ? []
      : await tx
          .select()
          .from(refunds)
          .where(
            and(
              eq(refunds.id, r.refundRowId),
              eq(refunds.paymentId, r.paymentId),
              eq(refunds.kind, "REFUND"),
              isNull(refunds.stripeRefundId)
            )
          )
          .for("update");
  const existing = byStripeId ?? byOurId;
  const refundedAt = r.status === "SUCCEEDED" ? (r.refundedAt ?? sql`now()`) : null;

  if (!existing) {
    const [row] = await tx
      .insert(refunds)
      .values({
        paymentId: r.paymentId,
        kind: "REFUND",
        amountCents: r.amountCents,
        status: r.status,
        reason: "OTHER",
        note: "Refunded in the Stripe Dashboard",
        needsReview: true,
        stripeRefundId: r.stripeRefundId,
        refundedAt,
      })
      .returning({ id: refunds.id });
    return {
      id: row.id,
      created: true,
      statusChanged: true,
      live: isLive(r.status),
      previousStatus: null,
    };
  }

  const forward = REFUND_RANK[r.status] > REFUND_RANK[existing.status];
  const status = forward ? r.status : existing.status;
  if (forward || existing.stripeRefundId !== r.stripeRefundId) {
    await tx
      .update(refunds)
      .set({
        stripeRefundId: r.stripeRefundId,
        status,
        // A refund that succeeded keeps when it did, even if it fails later.
        refundedAt: existing.refundedAt ?? refundedAt,
        updatedAt: sql`now()`,
      })
      .where(eq(refunds.id, existing.id));
  }
  return {
    id: existing.id,
    created: false,
    statusChanged: forward,
    live: isLive(status),
    previousStatus: existing.status,
  };
}

export async function updateRefund(
  tx: Tx,
  id: string,
  patch: Partial<typeof refunds.$inferInsert>
): Promise<void> {
  await tx
    .update(refunds)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(refunds.id, id));
}

/** The label migrated credits carry (SCHEMA §8.9), and where they sort. */
const CREDIT_LABEL = "Refund credit";
const CREDIT_SORT_ORDER = 100;

/**
 * The refund's REFUND_CREDIT line: how much of it lowers the price (rule
 * 9.1). creditCents is the size of the credit, 0 … the refund; 0 deletes it.
 */
export async function setRefundCredit(
  tx: Tx,
  r: { tripId: string; refundId: string; creditCents: number }
): Promise<void> {
  if (r.creditCents <= 0) {
    await tx
      .delete(tripLines)
      .where(and(eq(tripLines.refundId, r.refundId), eq(tripLines.kind, "REFUND_CREDIT")));
    return;
  }
  const amountCents = -r.creditCents;
  await tx
    .insert(tripLines)
    .values({
      tripId: r.tripId,
      kind: "REFUND_CREDIT",
      label: CREDIT_LABEL,
      quantity: 1,
      unitCents: amountCents,
      amountCents,
      refundId: r.refundId,
      sortOrder: CREDIT_SORT_ORDER,
    })
    .onConflictDoUpdate({
      target: tripLines.refundId,
      set: { unitCents: amountCents, amountCents, updatedAt: sql`now()` },
    });
}

const DISPUTE_FIELDS = [
  "paymentId",
  "amountCents",
  "status",
  "reason",
  "evidenceDueAt",
  "openedAt",
  "closedAt",
] as const;

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  return (a ?? null) === (b ?? null);
}

/** By stripe_dispute_id. changed is false when Stripe told us nothing new. */
export async function upsertDispute(
  tx: Tx,
  d: typeof disputes.$inferInsert
): Promise<{ id: string; changed: boolean; before: DisputeRow | null }> {
  const [before] = await tx
    .select()
    .from(disputes)
    .where(eq(disputes.stripeDisputeId, d.stripeDisputeId))
    .for("update");
  if (!before) {
    const [row] = await tx.insert(disputes).values(d).returning({ id: disputes.id });
    return { id: row.id, changed: true, before: null };
  }
  const changed = DISPUTE_FIELDS.some((k) => d[k] !== undefined && !sameValue(d[k], before[k]));
  if (changed) {
    const { id: _id, createdAt: _createdAt, ...rest } = d;
    await tx
      .update(disputes)
      .set({ ...rest, updatedAt: sql`now()` })
      .where(eq(disputes.id, before.id));
  }
  return { id: before.id, changed, before };
}

/**
 * A `legacy:<payment id>` placeholder (SCHEMA §8.9) takes Stripe's real
 * dispute id, so upsertDispute finds it from then on. False when there is no
 * such placeholder.
 */
export async function relinkLegacyDispute(
  tx: Tx,
  r: { paymentId: string; stripeDisputeId: string }
): Promise<boolean> {
  const moved = await tx
    .update(disputes)
    .set({ stripeDisputeId: r.stripeDisputeId, updatedAt: sql`now()` })
    .where(
      and(
        eq(disputes.stripeDisputeId, `legacy:${r.paymentId}`),
        eq(disputes.paymentId, r.paymentId)
      )
    )
    .returning({ id: disputes.id });
  return moved.length > 0;
}

/**
 * A hand refund (Zelle, cash, check) staff marked sent: PENDING → SUCCEEDED
 * with the day it went out. Only a refund with no Stripe id moves here.
 * Returns false when it wasn't pending any more (a double click).
 */
export async function settleHandRefund(
  tx: Tx,
  refundId: string,
  refundedAt: Date
): Promise<boolean> {
  const rows = await tx
    .update(refunds)
    .set({ status: "SUCCEEDED", refundedAt, updatedAt: sql`now()` })
    .where(
      and(eq(refunds.id, refundId), eq(refunds.status, "PENDING"), isNull(refunds.stripeRefundId))
    )
    .returning({ id: refunds.id });
  return rows.length > 0;
}
