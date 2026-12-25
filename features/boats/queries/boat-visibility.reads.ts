import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, events } from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";

/** Who took a hidden boat off the site: the KOS team, or its owner from the portal. */
export type HiddenBy = "TEAM" | "OWNER";

/**
 * Who took each of these boats off the site, from the boat's history. A boat that's live, or that
 * nobody is on record for, is left out. The owner's own switch wrote no history before 2026-12-25,
 * so a self-listed boat that's hidden although its last change put it live was hidden by its owner.
 */
export async function getHiddenBy(
  q: Queryable,
  boatIds: readonly string[]
): Promise<Map<string, HiddenBy>> {
  if (boatIds.length === 0) return new Map();
  const wentLive = sql<string>`${events.after} ->> 'active'`;
  const rows = await q
    .selectDistinctOn([events.boatId], {
      boatId: boats.id,
      managedBy: boats.managedBy,
      actorKind: events.actorKind,
      wentLive,
    })
    .from(events)
    .innerJoin(boats, eq(boats.id, events.boatId))
    .where(
      and(
        inArray(events.boatId, [...boatIds]),
        eq(events.type, EVENT_TYPES.BOAT_SETTINGS_CHANGED),
        sql`${wentLive} is not null`,
        eq(boats.active, false)
      )
    )
    .orderBy(events.boatId, desc(events.createdAt));
  const out = new Map<string, HiddenBy>();
  for (const r of rows) {
    if (r.wentLive === "false") out.set(r.boatId, r.actorKind === "OWNER" ? "OWNER" : "TEAM");
    else if (r.managedBy === "OWNER") out.set(r.boatId, "OWNER");
  }
  return out;
}
