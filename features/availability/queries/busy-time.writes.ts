import { and, asc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { busyTimes, tripBoats, trips } from "@/database/schema";
import {
  BLOCK_KINDS,
  HOLD_KINDS,
  type BlockKind,
  type BusyKind,
  type TripBusyKind,
} from "@/shared/domain/values";
import { isExclusionViolation, SlotTakenError } from "@/shared/lib/errors";
import { BUSY_ROW_FIELDS, type BusyRow } from "./busy-time.reads";

/**
 * Writes of busy_time, the calendar the database guards (SCHEMA §4). Rows are
 * locked and written in boat_id order (ARCHITECTURE 2, lock order 5), so two
 * transactions never wait on each other's rows in a circle.
 *
 * A write the exclusion constraint refuses throws SlotTakenError with no
 * conflicts: the transaction is aborted, so they can't be read here. The use
 * case runs the write in a savepoint and reads them back after (claimSlot).
 */

const NO_OVERLAP = "busy_time_no_overlap";

function slotTaken(error: unknown): unknown {
  return isExclusionViolation(error, NO_OVERLAP) ? new SlotTakenError([]) : error;
}

/** An expired hold that was deleted. */
export interface ExpiredHold {
  tripBoatId: string;
  tripId: string;
  boatId: string;
  kind: BusyKind;
  expiresAt: Date | null;
}

/**
 * Deletes holds whose expires_at has passed (on these boats, if given). Returns what it deleted.
 *
 * - With boats (a booking clearing its way): waits for rows another
 *   transaction holds, then deletes whatever is still expired.
 * - Without (the sweeper): skips rows, and holds of trips, that another
 *   transaction has locked, so it never waits. They're cleared by that
 *   transaction or the next sweep. Their trips stay locked until it commits,
 *   so the sweeper's events on them never wait either.
 */
export async function deleteExpiredHolds(
  tx: Tx,
  now: Date,
  boatIds?: string[]
): Promise<ExpiredHold[]> {
  if (boatIds && boatIds.length === 0) return [];
  const candidates = tx
    .select({
      id: busyTimes.id,
      tripBoatId: tripBoats.id,
      tripId: tripBoats.tripId,
      boatId: busyTimes.boatId,
      kind: busyTimes.kind,
      expiresAt: busyTimes.expiresAt,
    })
    .from(busyTimes)
    .innerJoin(tripBoats, eq(tripBoats.id, busyTimes.tripBoatId))
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(
      and(
        inArray(busyTimes.kind, [...HOLD_KINDS]),
        lt(busyTimes.expiresAt, now),
        boatIds ? inArray(busyTimes.boatId, boatIds) : undefined
      )
    )
    .orderBy(asc(busyTimes.boatId), asc(busyTimes.id));
  const doomed = boatIds
    ? await candidates.for("update", { of: busyTimes })
    : await candidates.for("update", { of: [busyTimes, trips], skipLocked: true });
  if (doomed.length === 0) return [];
  await tx.delete(busyTimes).where(
    inArray(
      busyTimes.id,
      doomed.map((d) => d.id)
    )
  );
  return doomed.map(({ id: _id, ...hold }) => hold);
}

/** Inserts or updates the trip boat's one busy row. 23P01 becomes SlotTakenError. */
export async function upsertTripBusy(
  tx: Tx,
  r: {
    tripBoatId: string;
    boatId: string;
    kind: TripBusyKind;
    startsAt: Date;
    endsAt: Date;
    busyUntil: Date;
    expiresAt: Date | null;
  }
): Promise<void> {
  const values = {
    boatId: r.boatId,
    kind: r.kind,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    busyUntil: r.busyUntil,
    expiresAt: r.expiresAt,
  };
  try {
    await tx
      .insert(busyTimes)
      .values({ tripBoatId: r.tripBoatId, ...values })
      .onConflictDoUpdate({
        target: busyTimes.tripBoatId,
        set: { ...values, updatedAt: sql`now()` },
      });
  } catch (error) {
    throw slotTaken(error);
  }
}

/**
 * Moves the trip boat's row to new times, boat and busy_until, keeping its
 * kind and expiry. False when it has no row. 23P01 becomes SlotTakenError.
 */
export async function rewriteTripBusyWindow(
  tx: Tx,
  tripBoatId: string,
  w: { boatId: string; startsAt: Date; endsAt: Date; busyUntil: Date }
): Promise<boolean> {
  try {
    const rows = await tx
      .update(busyTimes)
      .set({ ...w, updatedAt: sql`now()` })
      .where(eq(busyTimes.tripBoatId, tripBoatId))
      .returning({ id: busyTimes.id });
    return rows.length > 0;
  } catch (error) {
    throw slotTaken(error);
  }
}

/** Locks these trip boats' rows in boat_id order. Returns their ids. */
async function lockTripBusyRows(tx: Tx, tripBoatIds: string[]): Promise<string[]> {
  const rows = await tx
    .select({ id: busyTimes.id })
    .from(busyTimes)
    .where(inArray(busyTimes.tripBoatId, tripBoatIds))
    .orderBy(asc(busyTimes.boatId), asc(busyTimes.id))
    .for("update");
  return rows.map((r) => r.id);
}

/** Changes the rows' kind and expiry (a hold kind needs an expiry; the others none). */
export async function setTripBusyKind(
  tx: Tx,
  tripBoatIds: string[],
  kind: TripBusyKind,
  expiresAt: Date | null
): Promise<void> {
  if (tripBoatIds.length === 0) return;
  const ids = await lockTripBusyRows(tx, tripBoatIds);
  if (ids.length === 0) return;
  await tx
    .update(busyTimes)
    .set({ kind, expiresAt, updatedAt: sql`now()` })
    .where(inArray(busyTimes.id, ids));
}

export async function deleteTripBusy(tx: Tx, tripBoatIds: string[]): Promise<void> {
  if (tripBoatIds.length === 0) return;
  const ids = await lockTripBusyRows(tx, tripBoatIds);
  if (ids.length === 0) return;
  await tx.delete(busyTimes).where(inArray(busyTimes.id, ids));
}

/**
 * Deletes rows whose busy_until has passed. Rows another transaction has
 * locked are left for the next sweep.
 */
export async function deletePastBusy(tx: Tx, now: Date): Promise<number> {
  const past = await tx
    .select({ id: busyTimes.id })
    .from(busyTimes)
    .where(lt(busyTimes.busyUntil, now))
    .orderBy(asc(busyTimes.boatId), asc(busyTimes.id))
    .for("update", { skipLocked: true });
  if (past.length === 0) return 0;
  await tx.delete(busyTimes).where(
    inArray(
      busyTimes.id,
      past.map((p) => p.id)
    )
  );
  return past.length;
}

/** A staff or owner block. 23P01 becomes SlotTakenError. Returns its id. */
export async function insertBlock(
  tx: Tx,
  b: {
    boatId: string;
    kind: BlockKind;
    startsAt: Date;
    endsAt: Date;
    busyUntil: Date;
    note: string | null;
    userId: string | null;
  }
): Promise<string> {
  try {
    const [row] = await tx
      .insert(busyTimes)
      .values({
        boatId: b.boatId,
        kind: b.kind,
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        busyUntil: b.busyUntil,
        note: b.note,
        createdByUserId: b.userId,
      })
      .returning({ id: busyTimes.id });
    return row.id;
  } catch (error) {
    throw slotTaken(error);
  }
}

/** Deletes a block (never a trip's row). Null when there's no such block. */
export async function deleteBlock(tx: Tx, id: string): Promise<BusyRow | null> {
  const [row] = await tx
    .delete(busyTimes)
    .where(and(eq(busyTimes.id, id), inArray(busyTimes.kind, [...BLOCK_KINDS])))
    .returning(BUSY_ROW_FIELDS);
  return row ?? null;
}

/**
 * The boat's blocks that still guard time, or would with `turnaroundMinutes`
 * of padding (their busy_until, or their end plus that turnaround, is still
 * ahead). Locked in id order, for a re-pad after the turnaround changed.
 */
export async function lockBlocksToRepad(
  tx: Tx,
  boatId: string,
  now: Date,
  turnaroundMinutes: number
): Promise<{ id: string; kind: BlockKind; startsAt: Date; endsAt: Date; busyUntil: Date }[]> {
  const rows = await tx
    .select({
      id: busyTimes.id,
      kind: busyTimes.kind,
      startsAt: busyTimes.startsAt,
      endsAt: busyTimes.endsAt,
      busyUntil: busyTimes.busyUntil,
    })
    .from(busyTimes)
    .where(
      and(
        eq(busyTimes.boatId, boatId),
        inArray(busyTimes.kind, [...BLOCK_KINDS]),
        or(
          gt(busyTimes.busyUntil, now),
          gt(busyTimes.endsAt, new Date(now.getTime() - turnaroundMinutes * 60_000))
        )
      )
    )
    .orderBy(asc(busyTimes.id))
    .for("update");
  return rows.map((r) => ({ ...r, kind: r.kind as BlockKind }));
}

/** Moves a block's busy_until (its padded end). 23P01 becomes SlotTakenError. */
export async function setBlockBusyUntil(tx: Tx, id: string, busyUntil: Date): Promise<void> {
  try {
    await tx
      .update(busyTimes)
      .set({ busyUntil, updatedAt: sql`now()` })
      .where(and(eq(busyTimes.id, id), inArray(busyTimes.kind, [...BLOCK_KINDS])));
  } catch (error) {
    throw slotTaken(error);
  }
}
