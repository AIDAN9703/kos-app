import { asc, eq, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { tripBoatCrew, tripBoats } from "@/database/schema";
import { AccessDenied, isExclusionViolation, SlotTakenError } from "@/shared/lib/errors";
import { isUuid } from "@/shared/lib/utils/general-utils";
import type { TripBoatRow } from "../trip.types";

export async function insertTripBoat(
  tx: Tx,
  row: typeof tripBoats.$inferInsert
): Promise<{ id: string }> {
  const [created] = await tx.insert(tripBoats).values(row).returning({ id: tripBoats.id });
  return created;
}

/** FOR UPDATE, in id order (lock order step 2). Dropped boats too: callers filter removedAt. */
export async function lockTripBoats(tx: Tx, tripId: string): Promise<TripBoatRow[]> {
  return tx
    .select()
    .from(tripBoats)
    .where(eq(tripBoats.tripId, tripId))
    .orderBy(asc(tripBoats.id))
    .for("update");
}

/** FOR UPDATE. AccessDenied 404 when it isn't there. Lock its trip first (lock order). */
export async function lockTripBoat(tx: Tx, id: string): Promise<TripBoatRow> {
  const [row] = isUuid(id)
    ? await tx.select().from(tripBoats).where(eq(tripBoats.id, id)).for("update")
    : [];
  if (!row) throw new AccessDenied("That boat isn't on a trip.", 404);
  return row;
}

/**
 * A boat or time change re-checks busy_time through its composite FK: 23P01 becomes SlotTakenError.
 * The transaction is aborted by then, so the clash can't be read back; callers
 * that want to show it check findBusyConflicts first.
 */
export async function updateTripBoat(
  tx: Tx,
  id: string,
  patch: Partial<typeof tripBoats.$inferInsert>
): Promise<void> {
  try {
    await tx
      .update(tripBoats)
      .set({ updatedAt: sql`now()`, ...patch })
      .where(eq(tripBoats.id, id));
  } catch (error) {
    if (isExclusionViolation(error, "busy_time_no_overlap")) {
      throw new SlotTakenError([], "That boat is already busy at that time.");
    }
    throw error;
  }
}

export async function replaceCrew(
  tx: Tx,
  tripBoatId: string,
  crew: { userId: string; role: string | null }[]
): Promise<void> {
  await tx.delete(tripBoatCrew).where(eq(tripBoatCrew.tripBoatId, tripBoatId));
  const seen = new Set<string>();
  const rows = crew
    .filter((c) => (seen.has(c.userId) ? false : (seen.add(c.userId), true)))
    .map((c, sortOrder) => ({ tripBoatId, userId: c.userId, role: c.role, sortOrder }));
  if (rows.length > 0) await tx.insert(tripBoatCrew).values(rows);
}

/**
 * The captain's advisory lock for this transaction (lock order step 6, after
 * the trip): two trips can't both take the same captain for the same time
 * (rule 12.2, risk 19).
 */
export async function lockCaptain(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`captain:${userId}`}))`);
}

/**
 * A crew member's advisory lock, as lockCaptain (after the trip): setCrew
 * putting them on a boat and Stop being crew taking them off wait for each
 * other, so neither misses the other's write.
 */
export async function lockCrewMember(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`crew:${userId}`}))`);
}
