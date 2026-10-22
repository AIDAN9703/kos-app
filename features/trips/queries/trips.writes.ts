import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { legacyQuoteLinks, payments, trips } from "@/database/schema";
import { AccessDenied } from "@/shared/lib/errors";
import type { TripRow } from "../trip.types";
import { isUuid } from "./trip-sql";

export async function insertTrip(
  tx: Tx,
  row: typeof trips.$inferInsert
): Promise<{ id: string; number: number }> {
  const [created] = await tx
    .insert(trips)
    .values(row)
    .returning({ id: trips.id, number: trips.number });
  return created;
}

/**
 * SELECT … FOR UPDATE: always the first lock of a money event. AccessDenied 404 when it isn't
 * there.
 */
export async function lockTrip(tx: Tx, id: string): Promise<TripRow> {
  const [row] = isUuid(id)
    ? await tx.select().from(trips).where(eq(trips.id, id)).for("update")
    : [];
  if (!row) throw new AccessDenied("That trip doesn't exist.", 404);
  return row;
}

/** Updates the trip and stamps updated_at. */
export async function updateTrip(
  tx: Tx,
  id: string,
  patch: Partial<typeof trips.$inferInsert>
): Promise<void> {
  await tx
    .update(trips)
    .set({ updatedAt: sql`now()`, ...patch })
    .where(eq(trips.id, id));
}

/**
 * Deletes a hidden_until_paid trip with no SUCCEEDED or PROCESSING payment,
 * after its PENDING and CANCELLED payments. False when it isn't one (or a
 * payment in any other state is on it). Its boats, lines, busy rows and events
 * go with it (ON DELETE CASCADE).
 */
export async function deleteHiddenTrip(tx: Tx, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const [trip] = await tx
    .select({ hidden: trips.hiddenUntilPaid })
    .from(trips)
    .where(eq(trips.id, id))
    .for("update");
  if (!trip || !trip.hidden) return false;
  const [other] = await tx
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.tripId, id), notInArray(payments.state, ["PENDING", "CANCELLED"])))
    .limit(1);
  if (other) return false;
  await tx
    .delete(payments)
    .where(and(eq(payments.tripId, id), inArray(payments.state, ["PENDING", "CANCELLED"])));
  const deleted = await tx
    .delete(trips)
    .where(and(eq(trips.id, id), eq(trips.hiddenUntilPaid, true)))
    .returning({ id: trips.id });
  return deleted.length > 0;
}

/** Idempotent: a token already linked is left as it is. */
export async function insertLegacyQuoteLink(tx: Tx, token: string, tripId: string): Promise<void> {
  await tx.insert(legacyQuoteLinks).values({ token, tripId }).onConflictDoNothing();
}
