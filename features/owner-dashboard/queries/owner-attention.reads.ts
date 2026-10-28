import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boatExternalCalendars, boatRates, boats } from "@/database/schema";
import type { OwnerBoatProblems } from "../owner-insights";

export type { OwnerBoatProblems };

/**
 * What Needs attention (PORTALS 4.1, 9.10) flags on an owner's boats beyond
 * the boat itself: live rates with no owner net, and connected calendars
 * that are on and whose last sync failed. One entry per boat with a problem.
 */
export async function ownerBoatProblems(q: Queryable, ownerAccountId: string): Promise<OwnerBoatProblems[]> {
  const rates = await q
    .select({ boatId: boatRates.boatId, unit: boatRates.unit, quantity: boatRates.quantity })
    .from(boatRates)
    .innerJoin(boats, eq(boats.id, boatRates.boatId))
    .where(
      and(
        eq(boats.ownerAccountId, ownerAccountId),
        eq(boatRates.isActive, true),
        isNull(boatRates.ownerNetCents)
      )
    )
    .orderBy(asc(boatRates.boatId), asc(boatRates.unit), asc(boatRates.quantity));
  const calendars = await q
    .select({ boatId: boatExternalCalendars.boatId, name: boatExternalCalendars.name })
    .from(boatExternalCalendars)
    .innerJoin(boats, eq(boats.id, boatExternalCalendars.boatId))
    .where(
      and(
        eq(boats.ownerAccountId, ownerAccountId),
        eq(boatExternalCalendars.syncEnabled, true),
        sql`${boatExternalCalendars.lastSyncStatus} = 'ERROR'`
      )
    )
    .orderBy(asc(boatExternalCalendars.boatId), asc(boatExternalCalendars.name));

  const byBoat = new Map<string, OwnerBoatProblems>();
  const entry = (boatId: string) => {
    const found = byBoat.get(boatId) ?? { boatId, ratesWithoutNet: [], brokenCalendars: [] };
    byBoat.set(boatId, found);
    return found;
  };
  for (const r of rates) entry(r.boatId).ratesWithoutNet.push({ unit: r.unit, quantity: r.quantity });
  for (const c of calendars) entry(c.boatId).brokenCalendars.push(c.name);
  return [...byBoat.values()];
}
