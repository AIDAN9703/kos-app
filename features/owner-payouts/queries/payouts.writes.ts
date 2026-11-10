import { and, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { ownerAccounts, ownerPayouts, tripBoats } from "@/database/schema";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";

/**
 * The SQL that writes owner_payout and the payout columns of owner_account.
 * Every caller holds the trip lock, then the trip_boat lock (ARCHITECTURE 2,
 * lock order), so the coverage checked here can't change underneath it.
 * Succeeded money is never edited: a correction is a new row.
 */

/**
 * A PENDING Stripe transfer row when the trip boat still has that much
 * uncovered for this owner: owner pay − paid (any owner) − held and pending
 * (this owner). Nothing when the owner isn't the trip boat's owner any more,
 * when a transfer is already in flight (one PENDING per trip boat), or when
 * this payment was already split for it. The caller holds the trip_boat lock.
 */
export async function insertPendingTransferIfUncovered(
  tx: Tx,
  r: { ownerAccountId: string; tripBoatId: string; paymentId: string | null; amountCents: number }
): Promise<{ id: string } | null> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    INSERT INTO ${ownerPayouts} (owner_account_id, trip_boat_id, payment_id, amount_cents, method, status)
    SELECT ${r.ownerAccountId}::uuid, ${r.tripBoatId}::uuid, ${r.paymentId}::uuid,
      ${r.amountCents}::bigint, 'STRIPE', 'PENDING'
    WHERE ${r.amountCents}::bigint > 0
      AND (SELECT tb.owner_pay_cents FROM ${tripBoats} tb
            WHERE tb.id = ${r.tripBoatId}::uuid AND tb.owner_account_id = ${r.ownerAccountId}::uuid)
        - (SELECT coalesce(sum(p.amount_cents - p.reversed_cents) FILTER (
              WHERE p.status = 'PAID'
                OR (p.status IN ('HELD', 'PENDING') AND p.owner_account_id = ${r.ownerAccountId}::uuid)), 0)
            FROM ${ownerPayouts} p WHERE p.trip_boat_id = ${r.tripBoatId}::uuid)
        >= ${r.amountCents}::bigint
    ON CONFLICT DO NOTHING
    RETURNING id`);
  return rows[0] ?? null;
}

/** Stripe made the transfer: the money is held in the owner's Stripe balance. */
export async function markTransferHeld(tx: Tx, id: string, transferId: string): Promise<void> {
  await tx
    .update(ownerPayouts)
    .set({
      status: "HELD",
      stripeTransferId: transferId,
      failureReason: null,
      updatedAt: sql`now()`,
    })
    .where(and(eq(ownerPayouts.id, id), eq(ownerPayouts.status, "PENDING")));
}

/** Stripe made no transfer. */
export async function markTransferFailed(tx: Tx, id: string, reason: string): Promise<void> {
  await tx
    .update(ownerPayouts)
    .set({ status: "FAILED", failureReason: reason, updatedAt: sql`now()` })
    .where(and(eq(ownerPayouts.id, id), eq(ownerPayouts.status, "PENDING")));
}

/** reversed_cents += cents on a HELD row; REVERSED once all of it is back. */
export async function addReversal(tx: Tx, id: string, cents: number): Promise<void> {
  if (cents <= 0) return;
  await tx
    .update(ownerPayouts)
    .set({
      reversedCents: sql`${ownerPayouts.reversedCents} + ${cents}`,
      status: sql`CASE WHEN ${ownerPayouts.reversedCents} + ${cents} >= ${ownerPayouts.amountCents}
        THEN 'REVERSED' ELSE ${ownerPayouts.status} END`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(ownerPayouts.id, id), eq(ownerPayouts.status, "HELD")));
}

/**
 * HELD → PAID for the rows one bank deposit carried. Only rows still HELD are
 * marked, so two runs at once mark (and announce) each row once. Returns what
 * each trip boat got.
 */
export async function markReleased(
  tx: Tx,
  ids: string[],
  stripePayoutId: string,
  at: Date
): Promise<{ tripBoatId: string; cents: number }[]> {
  if (ids.length === 0) return [];
  const marked = await tx
    .update(ownerPayouts)
    .set({ status: "PAID", stripePayoutId, paidAt: at, updatedAt: at })
    .where(and(inArray(ownerPayouts.id, ids), eq(ownerPayouts.status, "HELD")))
    .returning({
      tripBoatId: ownerPayouts.tripBoatId,
      amountCents: ownerPayouts.amountCents,
      reversedCents: ownerPayouts.reversedCents,
    });
  const perTripBoat = new Map<string, number>();
  for (const r of marked) {
    perTripBoat.set(
      r.tripBoatId,
      (perTripBoat.get(r.tripBoatId) ?? 0) + r.amountCents - r.reversedCents
    );
  }
  return [...perTripBoat].map(([tripBoatId, cents]) => ({ tripBoatId, cents }));
}

/**
 * A bank deposit failed: the money is back in the owner's Stripe balance, so
 * its rows go from PAID back to HELD and the next run deposits them again.
 * Returns their ids.
 */
export async function putBackHeld(tx: Tx, stripePayoutId: string): Promise<string[]> {
  const rows = await tx
    .update(ownerPayouts)
    .set({ status: "HELD", stripePayoutId: null, paidAt: null, updatedAt: sql`now()` })
    .where(
      and(
        eq(ownerPayouts.stripePayoutId, stripePayoutId),
        eq(ownerPayouts.status, "PAID"),
        eq(ownerPayouts.method, "STRIPE")
      )
    )
    .returning({ id: ownerPayouts.id });
  return rows.map((r) => r.id);
}

/** A payout staff made outside Stripe (Zelle), or one made before the app tracked payouts. */
export async function insertRecordedPayout(
  tx: Tx,
  r: {
    ownerAccountId: string;
    tripBoatId: string;
    amountCents: number;
    method: "ZELLE" | "OUTSIDE_APP";
    reference: string | null;
    paidAt: Date;
    userId: string;
  }
): Promise<{ id: string }> {
  const [row] = await tx
    .insert(ownerPayouts)
    .values({
      ownerAccountId: r.ownerAccountId,
      tripBoatId: r.tripBoatId,
      amountCents: r.amountCents,
      method: r.method,
      status: "PAID",
      reference: r.reference,
      paidAt: r.paidAt,
      createdByUserId: r.userId,
    })
    .returning({ id: ownerPayouts.id });
  return row;
}

/**
 * The negative PAID row that voids a Zelle or OUTSIDE_APP payout: same owner,
 * trip boat and method, minus the amount. The voided row is never edited or
 * deleted. ConflictError when it's already voided or isn't a recorded payout.
 */
export async function insertVoidRow(
  tx: Tx,
  r: { voidedPayoutId: string; userId: string; reason: string; at: Date }
): Promise<{ id: string; tripBoatId: string }> {
  const { rows } = await tx.execute<{ id: string; trip_boat_id: string }>(sql`
    INSERT INTO ${ownerPayouts} (owner_account_id, trip_boat_id, amount_cents, method, status, reference,
      paid_at, voids_payout_id, void_reason, created_by_user_id, created_at, updated_at)
    SELECT v.owner_account_id, v.trip_boat_id, -v.amount_cents, v.method, 'PAID', v.reference,
      ${r.at}::timestamptz, v.id, ${r.reason}, ${r.userId}::uuid, ${r.at}::timestamptz, ${r.at}::timestamptz
    FROM ${ownerPayouts} v
    WHERE v.id = ${r.voidedPayoutId}::uuid AND v.status = 'PAID' AND v.method IN ('ZELLE', 'OUTSIDE_APP')
      AND v.voids_payout_id IS NULL AND v.amount_cents > 0
    ON CONFLICT DO NOTHING
    RETURNING id, trip_boat_id`);
  const row = rows[0];
  if (!row)
    throw new ConflictError(
      "That payout is already voided, or isn't a recorded Zelle or outside-the-app payout."
    );
  return { id: row.id, tripBoatId: row.trip_boat_id };
}

/** The payout columns of owner_account, locked for a change (FOR UPDATE). AccessDenied 404 when missing. */
export async function lockOwnerPayoutAccount(
  tx: Tx,
  ownerAccountId: string
): Promise<{
  id: string;
  kind: "INDIVIDUAL" | "BUSINESS";
  isHouse: boolean;
  payoutMethod: "STRIPE" | "ZELLE" | null;
  zelleContact: string | null;
  stripeAccountId: string | null;
  stripePayoutsEnabled: boolean;
  stripeBankLast4: string | null;
  directDepositSince: Date | null;
  name: string;
  approvedZelleContact: string | null;
  approvedStripeAccountId: string | null;
  approvedBankLast4: string | null;
  payoutApprovedAt: Date | null;
}> {
  const [row] = await tx
    .select({
      id: ownerAccounts.id,
      kind: ownerAccounts.kind,
      isHouse: ownerAccounts.isHouse,
      payoutMethod: ownerAccounts.payoutMethod,
      zelleContact: ownerAccounts.zelleContact,
      stripeAccountId: ownerAccounts.stripeAccountId,
      stripePayoutsEnabled: ownerAccounts.stripePayoutsEnabled,
      stripeBankLast4: ownerAccounts.stripeBankLast4,
      directDepositSince: ownerAccounts.directDepositSince,
      name: ownerAccounts.name,
      approvedZelleContact: ownerAccounts.approvedZelleContact,
      approvedStripeAccountId: ownerAccounts.approvedStripeAccountId,
      approvedBankLast4: ownerAccounts.approvedBankLast4,
      payoutApprovedAt: ownerAccounts.payoutApprovedAt,
    })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, ownerAccountId))
    .for("update");
  if (!row) throw new AccessDenied("Owner not found", 404);
  return row;
}

/** The payout columns of owner_account, and what a super admin approved of them. */
export async function setOwnerPayoutColumns(
  tx: Tx,
  ownerAccountId: string,
  patch: {
    payoutMethod?: "STRIPE" | "ZELLE" | null;
    zelleContact?: string | null;
    stripeAccountId?: string | null;
    stripePayoutsEnabled?: boolean;
    stripeBankLast4?: string | null;
    directDepositSince?: Date | null;
    approvedZelleContact?: string | null;
    approvedStripeAccountId?: string | null;
    approvedBankLast4?: string | null;
    payoutApprovedAt?: Date;
    payoutApprovedByUserId?: string;
  }
): Promise<void> {
  await tx
    .update(ownerAccounts)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(ownerAccounts.id, ownerAccountId));
}
