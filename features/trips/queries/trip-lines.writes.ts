import { and, asc, eq, ne } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { tripCosts, tripLines } from "@/database/schema";
import type { TripCostKind } from "@/shared/domain/values";
import type { DraftLine } from "../domain/pricing";
import type { TripCostRow, TripLineRow } from "../trip.types";

async function linesOf(tx: Tx, tripId: string): Promise<TripLineRow[]> {
  return tx
    .select()
    .from(tripLines)
    .where(eq(tripLines.tripId, tripId))
    .orderBy(asc(tripLines.sortOrder), asc(tripLines.createdAt), asc(tripLines.id));
}

/**
 * Replaces every priced line. REFUND_CREDIT lines belong to payments and are
 * kept. `before` and `after` are all the trip's lines, refund credits
 * included, so totals worked out from them are the real ones.
 */
export async function replacePricedLines(
  tx: Tx,
  tripId: string,
  lines: DraftLine[],
  userId: string | null
): Promise<{ before: TripLineRow[]; after: TripLineRow[] }> {
  const before = await linesOf(tx, tripId);
  await tx
    .delete(tripLines)
    .where(and(eq(tripLines.tripId, tripId), ne(tripLines.kind, "REFUND_CREDIT")));
  if (lines.length > 0) {
    await tx.insert(tripLines).values(
      lines.map((l) => ({
        tripId,
        tripBoatId: l.tripBoatId,
        kind: l.kind,
        label: l.label,
        quantity: l.quantity,
        unitCents: l.unitCents,
        amountCents: l.unitCents * l.quantity,
        addOnId: l.addOnId,
        kosCostCents: l.kosCostCents,
        vendor: l.vendor,
        rateId: l.rateId,
        offerId: l.offerId,
        sortOrder: l.sortOrder,
        createdByUserId: userId,
      }))
    );
  }
  return { before, after: await linesOf(tx, tripId) };
}

/** Deletes the boat's priced lines (a dropped boat, rule 7.5) and returns them. */
export async function deleteLinesForTripBoat(tx: Tx, tripBoatId: string): Promise<TripLineRow[]> {
  return tx
    .delete(tripLines)
    .where(and(eq(tripLines.tripBoatId, tripBoatId), ne(tripLines.kind, "REFUND_CREDIT")))
    .returning();
}

export async function replaceCosts(
  tx: Tx,
  tripId: string,
  costs: {
    kind: TripCostKind;
    tripBoatId: string | null;
    label: string | null;
    vendor: string | null;
    amountCents: number;
  }[],
  userId: string | null
): Promise<{ before: TripCostRow[]; after: TripCostRow[] }> {
  const read = () =>
    tx
      .select()
      .from(tripCosts)
      .where(eq(tripCosts.tripId, tripId))
      .orderBy(asc(tripCosts.createdAt), asc(tripCosts.id));
  const before = await read();
  await tx.delete(tripCosts).where(eq(tripCosts.tripId, tripId));
  if (costs.length > 0) {
    await tx
      .insert(tripCosts)
      .values(costs.map((c) => ({ ...c, tripId, createdByUserId: userId })));
  }
  return { before, after: await read() };
}
