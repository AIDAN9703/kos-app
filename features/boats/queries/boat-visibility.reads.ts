import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, events } from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";

/**
 * Who took a hidden boat off the site: the KOS team, or its owner from the portal. UNKNOWN is a
 * self-listed boat with nothing on record, which its owner may have hidden.
 */
export type HiddenBy = "TEAM" | "OWNER" | "UNKNOWN";

/**
 * Who took each of these boats off the site, from the boat's history. Left out: a boat that's
 * live, an owner's listing the team hasn't turned on yet, and a boat KOS runs with nothing on
 * record. The owner's own switch wrote no history before 2026-12-25, so a self-listed boat that's
 * hidden although its last change put it live was hidden by its owner.
 */
export async function getHiddenBy(
  q: Queryable,
  boatIds: readonly string[]
): Promise<Map<string, HiddenBy>> {
  if (boatIds.length === 0) return new Map();
  const wentLive = sql<string | null>`${events.after} ->> 'active'`;
  const rows = await q
    .selectDistinctOn([boats.id], {
      boatId: boats.id,
      managedBy: boats.managedBy,
      actorKind: events.actorKind,
      wentLive,
    })
    .from(boats)
    .leftJoin(
      events,
      and(
        eq(events.boatId, boats.id),
        eq(events.type, EVENT_TYPES.BOAT_SETTINGS_CHANGED),
        sql`${wentLive} is not null`
      )
    )
    .where(
      and(
        inArray(boats.id, [...boatIds]),
        eq(boats.active, false),
        eq(boats.listingStatus, "APPROVED")
      )
    )
    .orderBy(boats.id, desc(events.createdAt));
  const out = new Map<string, HiddenBy>();
  for (const r of rows) {
    if (r.wentLive === "false") out.set(r.boatId, r.actorKind === "OWNER" ? "OWNER" : "TEAM");
    else if (r.managedBy === "OWNER") out.set(r.boatId, r.wentLive === null ? "UNKNOWN" : "OWNER");
  }
  return out;
}
