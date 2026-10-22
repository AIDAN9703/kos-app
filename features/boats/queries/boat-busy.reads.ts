import { and, asc, eq, gt, gte, isNull, or } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, busyTimes, tripBoats } from "@/database/schema";

const MINUTE_MS = 60_000;

/** The boat's turnaround in minutes, or null when there's no such boat. Not locked. */
export async function getTurnaroundMinutes(q: Queryable, boatId: string): Promise<number | null> {
  const [row] = await q
    .select({ turnaroundMinutes: boats.turnaroundMinutes })
    .from(boats)
    .where(eq(boats.id, boatId));
  return row?.turnaroundMinutes ?? null;
}

/**
 * The boat's trip busy rows that guard time now, or would with
 * `turnaroundMinutes` of padding: their busy_until, or their end plus that
 * turnaround, is still ahead. With their trips, in trip boat id order.
 * Blocks (no trip) and expired holds (cleared before any booking) aren't
 * included.
 */
export async function tripBusyToRepad(
  q: Queryable,
  boatId: string,
  now: Date,
  turnaroundMinutes: number
): Promise<{ tripBoatId: string; tripId: string; endsAt: Date; busyUntil: Date }[]> {
  return q
    .select({
      tripBoatId: tripBoats.id,
      tripId: tripBoats.tripId,
      endsAt: busyTimes.endsAt,
      busyUntil: busyTimes.busyUntil,
    })
    .from(busyTimes)
    .innerJoin(tripBoats, eq(tripBoats.id, busyTimes.tripBoatId))
    .where(
      and(
        eq(busyTimes.boatId, boatId),
        or(isNull(busyTimes.expiresAt), gte(busyTimes.expiresAt, now)),
        or(
          gt(busyTimes.busyUntil, now),
          gt(busyTimes.endsAt, new Date(now.getTime() - turnaroundMinutes * MINUTE_MS))
        )
      )
    )
    .orderBy(asc(tripBoats.id));
}
