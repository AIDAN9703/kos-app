import { and, asc, eq, gt, gte, inArray, lt, lte, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, ownerAccounts, ownerPayouts, regions, tripBoats, trips } from "@/database/schema";
import { boatTimezoneSql, tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import type { TripStage } from "@/shared/domain/values";

/**
 * What the jobs read that no other module's queries cover: boats whose
 * insurance is ending, and the rows of the monthly statements. Trip work
 * comes from trips' tripsNeedingWork, owner pay from owner-payouts'
 * payoutLines, and owners' recipients from its ownerPayRecipients. Time zones
 * are the trips module's (tripTimezoneSql, boatTimezoneSql), so a statement
 * dates a trip as the owner portal and the payout emails do.
 */

/** The boat's shown name. */
const boatName = sql<string>`coalesce(nullif(${boats.displayTitle}, ''), ${boats.name})`;

export interface InsuranceEnding {
  boatId: string;
  boatName: string;
  insuranceExpiry: Date;
  /** The boat's time zone (boatTimezoneSql). */
  timezone: string;
  ownerAccountId: string;
  ownerIsHouse: boolean;
}

/** Live boats whose insurance ends after `after` and no later than `until` (rule 3.7). */
export async function boatsWithInsuranceEnding(
  q: Queryable,
  range: { after: Date; until: Date }
): Promise<InsuranceEnding[]> {
  const rows = await q
    .select({
      boatId: boats.id,
      boatName,
      insuranceExpiry: boats.insuranceExpiry,
      timezone: boatTimezoneSql,
      ownerAccountId: boats.ownerAccountId,
      ownerIsHouse: ownerAccounts.isHouse,
    })
    .from(boats)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
    .where(
      and(
        eq(boats.active, true),
        gt(boats.insuranceExpiry, range.after),
        lte(boats.insuranceExpiry, range.until)
      )
    )
    .orderBy(asc(boats.insuranceExpiry), asc(boats.id));
  return rows.flatMap((r) =>
    r.insuranceExpiry ? [{ ...r, insuranceExpiry: r.insuranceExpiry }] : []
  );
}

/** The time zones of the regions KOS runs trips in. */
export async function activeRegionTimezones(q: Queryable): Promise<string[]> {
  const rows = await q
    .selectDistinct({ timezone: regions.timezone })
    .from(regions)
    .where(eq(regions.isActive, true))
    .orderBy(asc(regions.timezone));
  return rows.map((r) => r.timezone);
}

export interface StatementTripBoatRow {
  tripBoatId: string;
  /** The owner at the time of the trip (trip_boat's snapshot, 11.8). */
  ownerAccountId: string;
  ownerName: string;
  startsAt: Date;
  /** The trip's time zone (tripTimezoneSql). */
  timezone: string;
  stage: TripStage;
  removedAt: Date | null;
  ownerPayCents: number | null;
}

/** Stages whose boats can owe an owner pay (a closed-without-money trip never does). */
const STATEMENT_STAGES: TripStage[] = ["RESERVED", "CONFIRMED", "COMPLETED", "CANCELLED"];

/**
 * Trip boats starting in [from, to) for every owner but the house account.
 * The caller narrows them to the region-local month, and reads where each
 * one's owner pay stands (and what holds it) with payoutLines.
 */
export async function statementTripBoats(
  q: Queryable,
  range: { from: Date; to: Date }
): Promise<StatementTripBoatRow[]> {
  return q
    .select({
      tripBoatId: tripBoats.id,
      ownerAccountId: tripBoats.ownerAccountId,
      ownerName: ownerAccounts.name,
      startsAt: tripBoats.startsAt,
      timezone: tripTimezoneSql,
      stage: trips.stage,
      removedAt: tripBoats.removedAt,
      ownerPayCents: tripBoats.ownerPayCents,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .where(
      and(
        eq(ownerAccounts.isHouse, false),
        eq(trips.hiddenUntilPaid, false),
        inArray(trips.stage, STATEMENT_STAGES),
        gte(tripBoats.startsAt, range.from),
        lt(tripBoats.startsAt, range.to)
      )
    )
    .orderBy(asc(tripBoats.startsAt), asc(tripBoats.id));
}

export interface StatementPayoutRow {
  payoutId: string;
  ownerAccountId: string;
  ownerName: string;
  tripBoatId: string;
  tripNumber: number;
  boatName: string;
  tripStartsAt: Date;
  /** The trip's time zone (tripTimezoneSql). */
  timezone: string;
  /** Negative on a void row. */
  amountCents: number;
  reversedCents: number;
  paidAt: Date;
}

/**
 * Payouts that reached an owner (PAID, void rows included) in [from, to),
 * for every owner but the house account. The caller narrows them to the
 * region-local month.
 */
export async function statementPayouts(
  q: Queryable,
  range: { from: Date; to: Date }
): Promise<StatementPayoutRow[]> {
  const rows = await q
    .select({
      payoutId: ownerPayouts.id,
      ownerAccountId: ownerPayouts.ownerAccountId,
      ownerName: ownerAccounts.name,
      tripBoatId: ownerPayouts.tripBoatId,
      tripNumber: trips.number,
      boatName,
      tripStartsAt: tripBoats.startsAt,
      timezone: tripTimezoneSql,
      amountCents: ownerPayouts.amountCents,
      reversedCents: ownerPayouts.reversedCents,
      paidAt: ownerPayouts.paidAt,
    })
    .from(ownerPayouts)
    .innerJoin(tripBoats, eq(tripBoats.id, ownerPayouts.tripBoatId))
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerPayouts.ownerAccountId))
    .where(
      and(
        eq(ownerPayouts.status, "PAID"),
        eq(ownerAccounts.isHouse, false),
        gte(ownerPayouts.paidAt, range.from),
        lt(ownerPayouts.paidAt, range.to)
      )
    )
    .orderBy(asc(ownerPayouts.paidAt), asc(ownerPayouts.id));
  return rows.flatMap((r) => (r.paidAt ? [{ ...r, paidAt: r.paidAt }] : []));
}
