import { and, asc, desc, eq, gt, gte, inArray, lt, lte, or, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boatExternalCalendarEvents,
  boatExternalCalendars,
  boatMakes,
  boatModels,
  boats,
  captainProfiles,
  customers,
  ownerAccounts,
  trips,
} from "@/database/schema";
import { getBoatRuleFacts } from "@/features/trips/queries/trip-boats.reads";
import { boatTimezoneSql } from "@/features/trips/queries/trip-sql";
import { addDays, type LocalDate } from "@/shared/domain/local-time";
import type { OwnerApproval, RegionId } from "@/shared/domain/values";
import type { BusyStretch, FleetBoatFacts, ImportedStretch } from "../domain/free-boats";
import type { BoatSize } from "../fleet.types";
import { listBusy } from "./busy-time.reads";

/**
 * Reads for the Calendar's boats × days grid and Find a free boat (PORTALS
 * 9.4, 9.5): the boats as rows and cards, the owners to filter by, imported
 * events in a range, the guests' names, and the captain estimate. The busy
 * rows come from listBusy, the items from listCalendar, the booking facts
 * from getBoatRuleFacts.
 */

/** A boat as a calendar row or a Find card. */
export interface FleetBoatRow {
  id: string;
  name: string;
  image: string | null;
  /** "Azimut 55", or null without a make. */
  model: string | null;
  capacity: number;
  regionId: RegionId | null;
  /** Its region's zone, else New York. */
  timezone: string;
  active: boolean;
  ownerAccountId: string;
  ownerName: string;
  ownerIsHouse: boolean;
  ownerApproval: OwnerApproval;
}

const SIZE_SEATS: Record<BoatSize, { min: number; max: number | null }> = {
  small: { min: 1, max: 6 },
  mid: { min: 7, max: 12 },
  large: { min: 13, max: null },
};

/**
 * The boats to draw, by length (feet), then name: live ones that match the
 * filters, plus any boat in `alsoIds` (one with something on the calendar
 * though it's off now). With `onlyIds`, just those boats (live or not),
 * still filtered. By length, not by name: names often start with the length
 * ("100ft …", "20ft …"), which sorts as text.
 */
export async function listFleetBoats(
  q: Queryable,
  f: {
    regionId?: RegionId | null;
    ownerAccountId?: string | null;
    size?: BoatSize | null;
    /** Seats at least this many (Find's group). */
    minSeats?: number | null;
    alsoIds?: readonly string[];
    onlyIds?: readonly string[];
  }
): Promise<FleetBoatRow[]> {
  if (f.onlyIds && f.onlyIds.length === 0) return [];
  const seats = f.size ? SIZE_SEATS[f.size] : null;
  const filters: (SQL | undefined)[] = [
    f.regionId ? eq(boats.regionId, f.regionId) : undefined,
    f.ownerAccountId ? eq(boats.ownerAccountId, f.ownerAccountId) : undefined,
    seats ? gte(boats.capacity, seats.min) : undefined,
    seats?.max != null ? lte(boats.capacity, seats.max) : undefined,
    f.minSeats ? gte(boats.capacity, f.minSeats) : undefined,
  ];
  const live = f.onlyIds
    ? and(inArray(boats.id, [...f.onlyIds]), ...filters)
    : and(eq(boats.active, true), ...filters);
  const also =
    !f.onlyIds && f.alsoIds && f.alsoIds.length > 0
      ? and(inArray(boats.id, [...f.alsoIds]), ...filters)
      : undefined;
  const rows = await q
    .select({
      id: boats.id,
      name: boats.name,
      image: boats.mainImage,
      make: boatMakes.name,
      model: boatModels.name,
      capacity: boats.capacity,
      regionId: boats.regionId,
      timezone: boatTimezoneSql,
      active: boats.active,
      ownerAccountId: boats.ownerAccountId,
      ownerName: ownerAccounts.name,
      ownerIsHouse: ownerAccounts.isHouse,
      ownerApproval: boats.ownerApproval,
    })
    .from(boats)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
    .leftJoin(boatMakes, eq(boatMakes.id, boats.makeId))
    .leftJoin(boatModels, eq(boatModels.id, boats.modelId))
    .where(also ? or(live, also) : live)
    .orderBy(asc(boats.lengthFt), asc(boats.name), asc(boats.id));
  return rows.map(({ make, model, regionId, ...r }) => ({
    ...r,
    regionId: regionId as RegionId | null,
    model: make ? [make, model].filter(Boolean).join(" ") : null,
  }));
}

/** The owners of live boats, for the owner filter: KOS fleet first, then by name. */
export async function listBoatOwners(
  q: Queryable
): Promise<{ id: string; name: string; isHouse: boolean }[]> {
  return q
    .selectDistinct({
      id: ownerAccounts.id,
      name: ownerAccounts.name,
      isHouse: ownerAccounts.isHouse,
    })
    .from(ownerAccounts)
    .innerJoin(boats, and(eq(boats.ownerAccountId, ownerAccounts.id), eq(boats.active, true)))
    .orderBy(desc(ownerAccounts.isHouse), asc(ownerAccounts.name), asc(ownerAccounts.id));
}

/** Events of the boats' enabled imported calendars that overlap the range. */
export async function listImportedEvents(
  q: Queryable,
  boatIds: readonly string[],
  range: { from: Date; to: Date }
): Promise<ImportedStretch[]> {
  if (boatIds.length === 0) return [];
  const e = boatExternalCalendarEvents;
  return q
    .select({ boatId: e.boatId, startsAt: e.startTime, endsAt: e.endTime, summary: e.summary })
    .from(e)
    .innerJoin(
      boatExternalCalendars,
      and(
        eq(boatExternalCalendars.id, e.externalCalendarId),
        eq(boatExternalCalendars.syncEnabled, true)
      )
    )
    .where(
      and(inArray(e.boatId, [...boatIds]), lt(e.startTime, range.to), gt(e.endTime, range.from))
    )
    .orderBy(asc(e.boatId), asc(e.startTime));
}

/** Each trip's guest, by trip id. */
export async function listTripGuestNames(
  q: Queryable,
  tripIds: readonly string[]
): Promise<Map<string, string>> {
  if (tripIds.length === 0) return new Map();
  const rows = await q
    .select({ tripId: trips.id, name: customers.name })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(inArray(trips.id, [...new Set(tripIds)]));
  return new Map(rows.map((r) => [r.tripId, r.name]));
}

/**
 * What a captain costs KOS before one is assigned: the median of the active
 * captains' default trip cost (assignCaptain copies the default onto the
 * trip). Null when no active captain has one set.
 */
export async function captainCostEstimate(q: Queryable): Promise<number | null> {
  const [row] = await q
    .select({
      median: sql<
        string | null
      >`percentile_disc(0.5) within group (order by ${captainProfiles.defaultTripCostCents})`,
    })
    .from(captainProfiles)
    .where(
      and(
        eq(captainProfiles.status, "ACTIVE"),
        sql`${captainProfiles.defaultTripCostCents} is not null`
      )
    );
  return row?.median == null ? null : Number(row.median);
}

const HOUR_MS = 3_600_000;

/**
 * What Find a free boat reads for a day (findFreeBoats is the rule): the
 * boats in the filters that seat the group, with their booking facts and
 * rates, and their live busy rows and imported events around the day: every
 * zone's version of it, and a day-long slot started late, turnaround included.
 */
export async function loadFindFacts(
  q: Queryable,
  f: Parameters<typeof listFleetBoats>[1],
  date: LocalDate
): Promise<{ boats: FleetBoatFacts[]; busy: BusyStretch[]; imports: ImportedStretch[] }> {
  const rows = await listFleetBoats(q, f);
  const facts = await getBoatRuleFacts(
    q,
    rows.map((r) => r.id)
  );
  const boats = rows.flatMap((r) => {
    const fact = facts.get(r.id);
    return fact
      ? [
          {
            ...fact,
            ownerApproval: r.ownerApproval,
            image: r.image,
            model: r.model,
            ownerName: r.ownerName,
          },
        ]
      : [];
  });
  const ids = boats.map((b) => b.boatId);
  const range = {
    from: new Date(Date.parse(`${date}T00:00:00Z`) - 14 * HOUR_MS),
    to: new Date(Date.parse(`${addDays(date, 2)}T00:00:00Z`) + 14 * HOUR_MS),
  };
  const busy = await listBusy(q, ids, range);
  const imports = await listImportedEvents(q, ids, range);
  return { boats, busy, imports };
}
