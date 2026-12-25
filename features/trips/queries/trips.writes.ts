import { and, asc, eq, inArray, isNotNull, isNull, notInArray, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { payments, tripBoats, trips } from "@/database/schema";
import { AccessDenied } from "@/shared/lib/errors";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { TERMS_VERSION } from "@/shared/domain/terms";
import type { TermsAgreed, TripRow } from "../trip.types";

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
 * there. Stamps figures_stale_at with this transaction's time: whatever follows under this lock
 * may change the trip's money, and the stamp commits or rolls back with it. runUseCase works the
 * trip's figures out again after COMMIT.
 */
export async function lockTrip(tx: Tx, id: string): Promise<TripRow> {
  const [found] = isUuid(id)
    ? await tx
        .select({
          row: trips,
          stamped: sql<boolean>`${trips.figuresStaleAt} is not distinct from now()`,
        })
        .from(trips)
        .where(eq(trips.id, id))
        .for("update")
    : [];
  if (!found) throw new AccessDenied("That trip doesn't exist.", 404);
  if (!found.stamped) {
    // Not updateTrip: updated_at stays.
    await tx.update(trips).set({ figuresStaleAt: sql`now()` }).where(eq(trips.id, id));
  }
  return found.row;
}

/**
 * The refresh's own lock: these trips in id order, skipping any another transaction holds.
 * Never stamps. FOR NO KEY UPDATE waits for lockTrip and other refreshes, not for the key
 * share an event or chat row's insert takes on its trip.
 */
export async function lockTripsForRefresh(
  tx: Tx,
  ids: string[]
): Promise<{ id: string; stale: boolean }[]> {
  return tx
    .select({ id: trips.id, stale: sql<boolean>`${trips.figuresStaleAt} is not null` })
    .from(trips)
    .where(inArray(trips.id, ids))
    .orderBy(asc(trips.id))
    .for("no key update", { skipLocked: true });
}

/** Clears the stamp on trips whose figures were just stored. The caller holds each row. */
export async function clearFiguresStale(tx: Tx, ids: string[]): Promise<void> {
  await tx
    .update(trips)
    .set({ figuresStaleAt: null })
    .where(and(inArray(trips.id, ids), isNotNull(trips.figuresStaleAt)));
}

/**
 * The boat's region is changing: its trips with no region of their own take their time zone
 * from it, so their figures are behind. Stamped like lockTrip, so runUseCase refreshes them.
 * These are closed trips: the open ones are locked and given the new region (region-move.ts).
 * It waits for any of those trips that is locked: call it before the boat is locked.
 */
export async function markFiguresStaleForBoat(tx: Tx, boatId: string): Promise<void> {
  await tx
    .update(trips)
    .set({ figuresStaleAt: sql`now()` })
    .where(
      and(
        isNull(trips.regionId),
        inArray(
          trips.id,
          tx.select({ id: tripBoats.tripId }).from(tripBoats).where(eq(tripBoats.boatId, boatId))
        )
      )
    );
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
 * The guest agreed to the terms (TERMS_VERSION) at `at`, by their login. Only
 * the first time: a trip keeps the terms it was agreed under. False when it
 * already had them.
 */
export async function recordTermsAccepted(
  tx: Tx,
  id: string,
  a: TermsAgreed & { at: Date; userId: string }
): Promise<boolean> {
  const updated = await tx
    .update(trips)
    .set({
      termsAcceptedAt: a.at,
      termsVersion: TERMS_VERSION,
      termsAcceptedByUserId: a.userId,
      termsAcceptedIp: a.ip,
      termsAcceptedUserAgent: a.userAgent,
      updatedAt: sql`now()`,
    })
    .where(and(eq(trips.id, id), isNull(trips.termsAcceptedAt)))
    .returning({ id: trips.id });
  return updated.length > 0;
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
