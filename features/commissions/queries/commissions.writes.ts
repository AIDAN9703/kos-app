import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { commissions } from "@/database/schema";
import type { LocalDate } from "@/shared/domain/local-time";
import type { CommissionBasis, CommissionPaidVia } from "@/shared/domain/values";

/**
 * Commission rows. They're locked after their trip (ARCHITECTURE 2, lock
 * order): every caller holds the trip first.
 */

const lockedColumns = {
  id: commissions.id,
  tripId: commissions.tripId,
  brokerId: commissions.brokerId,
  status: commissions.status,
  rateBps: commissions.rateBps,
  basis: commissions.basis,
  amountCents: commissions.amountCents,
  lockedAt: commissions.lockedAt,
  payableOn: commissions.payableOn,
};

export type LockedCommission = {
  id: string;
  tripId: string;
  brokerId: string;
  status: "OWED" | "PAID" | "CANCELLED";
  rateBps: number | null;
  basis: CommissionBasis;
  amountCents: number;
  lockedAt: Date | null;
  payableOn: LocalDate | null;
};

/** The trip's BROUGHT rows, any status, locked (FOR UPDATE), in id order. */
export async function lockTripCommissions(tx: Tx, tripId: string): Promise<LockedCommission[]> {
  return tx
    .select(lockedColumns)
    .from(commissions)
    .where(and(eq(commissions.tripId, tripId), eq(commissions.role, "BROUGHT")))
    .orderBy(asc(commissions.id))
    .for("update");
}

/** These rows, locked (FOR UPDATE), in id order. */
export async function lockCommissions(tx: Tx, ids: string[]): Promise<LockedCommission[]> {
  if (ids.length === 0) return [];
  return tx
    .select(lockedColumns)
    .from(commissions)
    .where(inArray(commissions.id, ids))
    .orderBy(asc(commissions.id))
    .for("update");
}

export async function insertCommission(
  tx: Tx,
  r: {
    tripId: string;
    brokerId: string;
    rateBps: number | null;
    basis: CommissionBasis;
    amountCents: number;
    lockedAt: Date | null;
    payableOn: LocalDate | null;
    createdByUserId: string | null;
  }
): Promise<{ id: string }> {
  const [row] = await tx
    .insert(commissions)
    .values({ ...r, role: "BROUGHT", status: "OWED" })
    .returning({ id: commissions.id });
  return row;
}

/** Updates an unpaid row (its amount, rate, lock, or back to OWED) and stamps updated_at. */
export async function updateCommission(
  tx: Tx,
  id: string,
  patch: Partial<{
    status: "OWED" | "CANCELLED";
    rateBps: number | null;
    basis: CommissionBasis;
    amountCents: number;
    lockedAt: Date | null;
    payableOn: LocalDate | null;
    note: string | null;
  }>
): Promise<void> {
  await tx
    .update(commissions)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(commissions.id, id));
}

/** Marks a row paid: the amount it was paid at, when, how, and the reference. */
export async function markCommissionPaid(
  tx: Tx,
  id: string,
  p: { amountCents: number; paidAt: Date; paidVia: CommissionPaidVia; reference: string | null; lockedAt: Date }
): Promise<void> {
  await tx
    .update(commissions)
    .set({ ...p, status: "PAID", updatedAt: sql`now()` })
    .where(and(eq(commissions.id, id), eq(commissions.status, "OWED")));
}
