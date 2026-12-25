import { and, asc, eq, getTableColumns, gt, gte, inArray, isNull, lt, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Queryable } from "@/database/client";
import {
  boatRates,
  boats,
  captainProfiles,
  crewProfiles,
  ownerAccounts,
  tripBoatCrew,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import type { Job } from "@/features/profiles/end-job.validation";
import {
  OPEN_STAGES,
  type RegionId,
  type TripStage,
} from "@/shared/domain/values";
import { parseRoles, type Role } from "@/shared/lib/auth/permissions";
import type { BoatRuleFacts } from "../domain/boat-rules";
import type { WorkerFacts } from "../domain/crew-rules";
import type { TripBoatRow } from "../trip.types";
import { boatTimezoneSql, tripTimezoneSql, uniqueIds } from "./trip-sql";

/** The stages in which a captain is taken for the trip's time (rule 12.2). */
const CAPTAIN_BUSY_STAGES: TripStage[] = ["QUOTED", "RESERVED", "CONFIRMED"];

/** The trip's boats in sort order; removed ones only with includeRemoved. */
export async function getTripBoats(
  q: Queryable,
  tripId: string,
  o: { includeRemoved?: boolean } = {}
): Promise<
  (TripBoatRow & {
    boatName: string;
    ownerIsHouse: boolean;
    turnaroundMinutes: number;
    crew: { userId: string; role: string | null }[];
  })[]
> {
  const rows = await q
    .select({
      ...getTableColumns(tripBoats),
      boatName: boats.name,
      ownerIsHouse: ownerAccounts.isHouse,
      turnaroundMinutes: boats.turnaroundMinutes,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .where(
      o.includeRemoved
        ? eq(tripBoats.tripId, tripId)
        : and(eq(tripBoats.tripId, tripId), isNull(tripBoats.removedAt))
    )
    .orderBy(asc(tripBoats.sortOrder), asc(tripBoats.startsAt), asc(tripBoats.id));
  if (rows.length === 0) return [];
  const crew = await q
    .select({
      tripBoatId: tripBoatCrew.tripBoatId,
      userId: tripBoatCrew.userId,
      role: tripBoatCrew.role,
    })
    .from(tripBoatCrew)
    .where(
      inArray(
        tripBoatCrew.tripBoatId,
        rows.map((r) => r.id)
      )
    )
    .orderBy(asc(tripBoatCrew.sortOrder), asc(tripBoatCrew.createdAt));
  return rows.map((r) => ({
    ...r,
    crew: crew.filter((c) => c.tripBoatId === r.id).map(({ userId, role }) => ({ userId, role })),
  }));
}

export async function getTripBoat(q: Queryable, id: string): Promise<TripBoatRow | null> {
  const [row] = await q.select().from(tripBoats).where(eq(tripBoats.id, id)).limit(1);
  return row ?? null;
}

/**
 * The captain's other trip boats in RESERVED, CONFIRMED or QUOTED that overlap
 * this time (rule 12.2). Dropped boats don't count.
 */
export async function findCaptainClashes(
  q: Queryable,
  captainUserId: string,
  startsAt: Date,
  endsAt: Date,
  exceptTripBoatId?: string
): Promise<{ tripBoatId: string; tripId: string; number: number }[]> {
  return q
    .select({ tripBoatId: tripBoats.id, tripId: trips.id, number: trips.number })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(
      and(
        eq(tripBoats.captainUserId, captainUserId),
        isNull(tripBoats.removedAt),
        inArray(trips.stage, CAPTAIN_BUSY_STAGES),
        lt(tripBoats.startsAt, endsAt),
        gt(tripBoats.endsAt, startsAt),
        exceptTripBoatId ? ne(tripBoats.id, exceptTripBoatId) : undefined
      )
    )
    .orderBy(asc(tripBoats.startsAt));
}

/** Which of these trip boats have a captain who is on another trip at the time (findCaptainClashes, for many). */
export async function captainClashTripBoatIds(
  q: Queryable,
  tripBoatIds: readonly string[]
): Promise<Set<string>> {
  if (tripBoatIds.length === 0) return new Set();
  const other = alias(tripBoats, "other");
  const rows = await q
    .selectDistinct({ id: tripBoats.id })
    .from(tripBoats)
    .innerJoin(
      other,
      and(
        eq(other.captainUserId, tripBoats.captainUserId),
        ne(other.id, tripBoats.id),
        isNull(other.removedAt),
        lt(other.startsAt, tripBoats.endsAt),
        gt(other.endsAt, tripBoats.startsAt)
      )
    )
    .innerJoin(trips, and(eq(trips.id, other.tripId), inArray(trips.stage, CAPTAIN_BUSY_STAGES)))
    .where(and(inArray(tripBoats.id, [...tripBoatIds]), isNull(tripBoats.removedAt)));
  return new Set(rows.map((r) => r.id));
}

/** A trip boat someone works on that hasn't started (listUpcomingJobBoats). */
export interface UpcomingJobBoat {
  tripId: string;
  tripNumber: number;
  tripBoatId: string;
  boatName: string;
  startsAt: Date;
  /** The boat's time zone, for the day it's on. */
  timezone: string;
}

/**
 * The trip boats this person works on as `job` (the captain, or one of the
 * crew) that a Stop being a captain or crew takes them off: still on an open
 * trip (Requested to Confirmed) that isn't in checkout, not dropped, and not
 * started by `now`. A trip under way, or past but still open, keeps its
 * people as history. By trip, then start.
 */
export async function listUpcomingJobBoats(
  q: Queryable,
  userId: string,
  job: Job,
  now: Date
): Promise<UpcomingJobBoat[]> {
  const works =
    job === "captain"
      ? eq(tripBoats.captainUserId, userId)
      : inArray(
          tripBoats.id,
          q
            .select({ id: tripBoatCrew.tripBoatId })
            .from(tripBoatCrew)
            .where(eq(tripBoatCrew.userId, userId))
        );
  return q
    .select({
      tripId: trips.id,
      tripNumber: trips.number,
      tripBoatId: tripBoats.id,
      boatName: boats.name,
      startsAt: tripBoats.startsAt,
      timezone: tripTimezoneSql,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(
      and(
        works,
        isNull(tripBoats.removedAt),
        inArray(trips.stage, [...OPEN_STAGES]),
        eq(trips.hiddenUntilPaid, false),
        gte(tripBoats.startsAt, now)
      )
    )
    .orderBy(asc(trips.id), asc(tripBoats.startsAt), asc(tripBoats.id));
}

/** What checkBoatWindow reads about each boat, rates included (inactive ones too: the rules skip them). */
export async function getBoatRuleFacts(
  q: Queryable,
  boatIds: string[]
): Promise<Map<string, BoatRuleFacts>> {
  const ids = uniqueIds(boatIds);
  const out = new Map<string, BoatRuleFacts>();
  if (ids.length === 0) return out;
  const rows = await q
    .select({
      boatId: boats.id,
      name: boats.name,
      active: boats.active,
      regionId: boats.regionId,
      timezone: boatTimezoneSql,
      capacity: boats.capacity,
      minRentalHours: boats.minRentalHours,
      advanceNoticeHours: boats.advanceNoticeHours,
      operatingStartMinute: boats.operatingStartMinute,
      operatingEndMinute: boats.operatingEndMinute,
      insuranceExpiry: boats.insuranceExpiry,
      instantBook: boats.instantBook,
      turnaroundMinutes: boats.turnaroundMinutes,
      ownerAccountId: boats.ownerAccountId,
      ownerIsHouse: ownerAccounts.isHouse,
      markupPercent: boats.markupPercent,
      cleaningFeeCents: boats.cleaningFeeCents,
    })
    .from(boats)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
    .where(inArray(boats.id, ids));
  const rates = await q
    .select({
      boatId: boatRates.boatId,
      id: boatRates.id,
      unit: boatRates.unit,
      quantity: boatRates.quantity,
      guestPriceCents: boatRates.guestPriceCents,
      ownerNetCents: boatRates.ownerNetCents,
      isActive: boatRates.isActive,
    })
    .from(boatRates)
    .where(inArray(boatRates.boatId, ids))
    .orderBy(asc(boatRates.sortOrder), asc(boatRates.unit), asc(boatRates.quantity));
  for (const r of rows) {
    out.set(r.boatId, {
      ...r,
      regionId: r.regionId as RegionId | null,
      rates: rates.filter((x) => x.boatId === r.boatId).map(({ boatId: _b, ...rate }) => rate),
    });
  }
  return out;
}

/**
 * Whose each boat is (PORTALS 7.1), for the composer's gold button: "Ask
 * Bayview and send", or "Send the quote" for KOS fleet.
 */
export async function getBoatAskFacts(
  q: Queryable,
  boatIds: string[]
): Promise<Map<string, { ownerName: string; ownerIsHouse: boolean }>> {
  const ids = uniqueIds(boatIds);
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({
      boatId: boats.id,
      ownerName: ownerAccounts.name,
      ownerIsHouse: ownerAccounts.isHouse,
    })
    .from(boats)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
    .where(inArray(boats.id, ids));
  return new Map(rows.map(({ boatId, ...r }) => [boatId, r]));
}

export async function getCaptainFacts(
  q: Queryable,
  userId: string
): Promise<{
  status: string;
  licenseExpiry: Date | null;
  maxPassengers: number | null;
  defaultTripCostCents: number | null;
  /** The login's roles and whether it's deactivated (crew-rules). */
  roles: Role[];
  banned: boolean;
} | null> {
  const [row] = await q
    .select({
      status: captainProfiles.status,
      licenseExpiry: captainProfiles.licenseExpiry,
      maxPassengers: captainProfiles.maxPassengers,
      defaultTripCostCents: captainProfiles.defaultTripCostCents,
      role: users.role,
      banned: users.banned,
    })
    .from(captainProfiles)
    .innerJoin(users, eq(users.id, captainProfiles.userId))
    .where(eq(captainProfiles.userId, userId))
    .limit(1);
  if (!row) return null;
  const { role, banned, ...profile } = row;
  return { ...profile, roles: parseRoles(role), banned: banned === true };
}

/** These logins and their crew profile's status, for setCrew's checks (crew-rules); an id with no login is left out. */
export async function getWorkerFacts(
  q: Queryable,
  userIds: readonly string[]
): Promise<WorkerFacts[]> {
  if (userIds.length === 0) return [];
  const rows = await q
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      banned: users.banned,
      crewStatus: crewProfiles.status,
    })
    .from(users)
    .leftJoin(crewProfiles, eq(crewProfiles.userId, users.id))
    .where(inArray(users.id, [...userIds]));
  return rows.map((r) => ({
    userId: r.userId,
    name: r.name.trim() || r.email,
    roles: parseRoles(r.role),
    banned: r.banned === true,
    crewStatus: r.crewStatus,
  }));
}
