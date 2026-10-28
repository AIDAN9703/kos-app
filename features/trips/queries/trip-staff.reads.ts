import { and, eq, inArray } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { trips } from "@/database/schema";

/**
 * Who each trip is assigned to (null: no one), for staffMayOpen. A trip
 * still hidden until its checkout is paid is left out, as the doors treat it
 * as not there.
 */
export async function tripStaffOf(q: Queryable, tripIds: readonly string[]): Promise<Map<string, string | null>> {
  const ids = [...new Set(tripIds)];
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({ id: trips.id, staffUserId: trips.staffUserId })
    .from(trips)
    .where(and(inArray(trips.id, ids), eq(trips.hiddenUntilPaid, false)));
  return new Map(rows.map((r) => [r.id, r.staffUserId]));
}
