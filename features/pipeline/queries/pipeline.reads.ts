import { and, asc, eq, exists, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, customers, inquiries, ownerAccounts, tripBoats, tripFigures, trips, users } from "@/database/schema";
import type { StaffScope } from "@/features/inquiries/inquiry.types";
import { leadListConditions } from "@/features/inquiries/queries/inquiries.reads";
import { captainClashTripBoatIds } from "@/features/trips/queries/trip-boats.reads";
import { firstStartSql, ownerDateTakenAtSql, payLaterSql, uniqueIds } from "@/features/trips/queries/trip-sql";
import { hasActiveBoat, listConditions } from "@/features/trips/queries/trips.reads";
import { DEFAULT_TIMEZONE, localDate, type LocalDate } from "@/shared/domain/local-time";
import type { BookedVia, BookingSource, OwnerDeclineReason, PaymentStatus, RegionId } from "@/shared/domain/values";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { leadLane, tripLane, type ItemLane } from "../domain/lanes";

/**
 * Trips' one list over leads and trips (PORTALS 9.2). The SQL finds which
 * leads and trips match, with their lane and the dates the list sorts by;
 * the door works out each row's Next with the pure rule, then filters,
 * sorts and pages in TypeScript (risk 17: fine at KOS volume). A converted
 * lead isn't listed (its trip is), nor a hidden Instant Book trip.
 */

interface PipelineFilters {
  text?: string;
  /** "me", "unassigned", or a staff user id. */
  staff?: "me" | "unassigned" | string;
  regionId?: RegionId;
  source?: BookingSource;
  boatId?: string;
  /** The boat's owner (only ever the boat's owner, 2.2). */
  ownerAccountId?: string;
  /** Trips with a boat still to end, or one already started; leads by the date they asked for. */
  time?: "upcoming" | "past";
  now: Date;
}

/** Which leads and trips the viewer sees: a broker only their own (section 9). */
export interface PipelineScope {
  leads: StaffScope | null;
  trips: StaffScope;
}

export interface PipelineItem {
  kind: "lead" | "trip";
  id: string;
  lane: ItemLane;
  createdAt: Date;
  /** A trip's first start, or the day a lead asked for (noon UTC). */
  firstDate: Date | null;
  closedAt: Date | null;
}

/** A LocalDate as noon UTC, so it sorts with trip times without shifting a day. */
function noonUtc(d: string | null): Date | null {
  return d ? new Date(`${d}T12:00:00Z`) : null;
}

async function leadItems(q: Queryable, f: PipelineFilters, scope: StaffScope): Promise<PipelineItem[]> {
  const where: (SQL | undefined)[] = [
    ...leadListConditions({ staff: f.staff, source: f.source, text: f.text }, scope),
    inArray(inquiries.status, ["NEW", "REPLIED", "CLOSED"]),
  ];
  if (f.regionId) where.push(eq(inquiries.regionId, f.regionId));
  if (f.boatId) where.push(isUuid(f.boatId) ? eq(inquiries.boatId, f.boatId) : sql`false`);
  if (f.ownerAccountId) {
    where.push(isUuid(f.ownerAccountId) ? eq(boats.ownerAccountId, f.ownerAccountId) : sql`false`);
  }
  if (f.time) {
    // A lead has no zone of its own: its date is read on the team's clock (Miami).
    const today = localDate(f.now, DEFAULT_TIMEZONE);
    // A lead with no date yet is still to come.
    where.push(
      f.time === "upcoming"
        ? or(isNull(inquiries.preferredDate), gte(inquiries.preferredDate, today))
        : and(isNotNull(inquiries.preferredDate), lt(inquiries.preferredDate, today))
    );
  }
  const rows = await q
    .select({
      id: inquiries.id,
      status: inquiries.status,
      createdAt: inquiries.createdAt,
      preferredDate: inquiries.preferredDate,
      closedAt: inquiries.closedAt,
    })
    .from(inquiries)
    .innerJoin(customers, eq(customers.id, inquiries.customerId))
    .leftJoin(boats, eq(boats.id, inquiries.boatId))
    .where(and(...where));
  return rows.flatMap((r) => {
    const lane = leadLane(r.status);
    return lane
      ? [{ kind: "lead" as const, id: r.id, lane, createdAt: r.createdAt, firstDate: noonUtc(r.preferredDate), closedAt: r.closedAt }]
      : [];
  });
}

async function tripItems(q: Queryable, f: PipelineFilters, scope: StaffScope): Promise<PipelineItem[]> {
  const where: SQL[] = listConditions(
    q,
    {
      staff: f.staff,
      regionId: f.regionId,
      boatId: f.boatId,
      text: f.text,
      from: f.time === "upcoming" ? f.now : undefined,
      to: f.time === "past" ? f.now : undefined,
      page: 1,
      pageSize: 1,
    },
    scope
  );
  if (f.source) where.push(eq(trips.source, f.source));
  if (f.ownerAccountId) {
    where.push(
      isUuid(f.ownerAccountId) ? hasActiveBoat(q, eq(tripBoats.ownerAccountId, f.ownerAccountId)) : sql`false`
    );
  }
  const rows = await q
    .select({
      id: trips.id,
      stage: trips.stage,
      createdAt: trips.createdAt,
      closedAt: trips.closedAt,
      firstStart: firstStartSql,
    })
    .from(trips)
    .where(and(...where));
  return rows.map((r) => ({
    kind: "trip" as const,
    id: r.id,
    lane: tripLane(r.stage),
    createdAt: r.createdAt,
    firstDate: r.firstStart,
    closedAt: r.closedAt,
  }));
}

/** Every lead and trip that matches, in every lane (the pills count them all). */
export async function listPipelineItems(
  q: Queryable,
  f: PipelineFilters,
  scope: PipelineScope
): Promise<PipelineItem[]> {
  // One query at a time: q may be a transaction (ARCHITECTURE 2, rule 3).
  const leads = scope.leads ? await leadItems(q, f, scope.leads) : [];
  const tripRows = await tripItems(q, f, scope.trips);
  return [...leads, ...tripRows];
}

/** What the Next rule needs about a trip beyond its board row: how it came in, and its boats' owners and captains. */
export interface TripNextExtras {
  bookedVia: BookedVia;
  createdAt: Date;
  /** How the row's Send and Nudge reach the guest: email, and a text only with consent. */
  guest: { email: string | null; phone: string | null; canText: boolean };
  boats: {
    tripBoatId: string;
    boatName: string;
    startsAt: Date;
    removedAt: Date | null;
    ownerName: string;
    ownerIsHouse: boolean;
    ownerOk: boolean;
    hasCaptain: boolean;
    /** The captain is on another trip at this time. */
    captainClash: boolean;
    /** The captain's name (their display name, else their email), for the row's captain emblem. */
    captainName: string | null;
    ownerPayCents: number | null;
    /** Where the owner's answer stands (ownerJob). */
    askedAt: Date | null;
    dueAt: Date | null;
    declinedAt: Date | null;
    declineReason: OwnerDeclineReason | null;
    dateTakenAt: Date | null;
  }[];
}

export async function loadTripNextExtras(q: Queryable, tripIds: string[]): Promise<Map<string, TripNextExtras>> {
  const ids = uniqueIds(tripIds);
  const out = new Map<string, TripNextExtras>();
  if (ids.length === 0) return out;
  const tripRows = await q
    .select({
      id: trips.id,
      bookedVia: trips.bookedVia,
      createdAt: trips.createdAt,
      email: customers.email,
      phone: customers.phone,
      smsConsentAt: customers.smsConsentAt,
      smsOptedOutAt: customers.smsOptedOutAt,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(inArray(trips.id, ids));
  const boatRows = await q
    .select({
      tripId: tripBoats.tripId,
      tripBoatId: tripBoats.id,
      boatName: boats.name,
      startsAt: tripBoats.startsAt,
      removedAt: tripBoats.removedAt,
      ownerName: ownerAccounts.name,
      ownerIsHouse: ownerAccounts.isHouse,
      ownerConfirmedAt: tripBoats.ownerConfirmedAt,
      captainUserId: tripBoats.captainUserId,
      captainName: users.name,
      captainEmail: users.email,
      ownerPayCents: tripBoats.ownerPayCents,
      askedAt: tripBoats.ownerAskedAt,
      dueAt: tripBoats.ownerAnswerDueAt,
      declinedAt: tripBoats.ownerDeclinedAt,
      declineReason: tripBoats.ownerDeclineReason,
      dateTakenAt: ownerDateTakenAtSql,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .leftJoin(users, eq(users.id, tripBoats.captainUserId))
    .where(inArray(tripBoats.tripId, ids))
    .orderBy(asc(tripBoats.startsAt), asc(tripBoats.sortOrder), asc(tripBoats.id));
  const clashes = await captainClashTripBoatIds(
    q,
    boatRows.map((b) => b.tripBoatId)
  );
  for (const t of tripRows) {
    out.set(t.id, {
      bookedVia: t.bookedVia,
      createdAt: t.createdAt,
      guest: {
        email: t.email,
        phone: t.phone,
        canText: t.phone !== null && t.smsConsentAt !== null && t.smsOptedOutAt === null,
      },
      boats: boatRows
        .filter((b) => b.tripId === t.id)
        .map((b) => ({
          tripBoatId: b.tripBoatId,
          boatName: b.boatName,
          startsAt: b.startsAt,
          removedAt: b.removedAt,
          ownerName: b.ownerName,
          ownerIsHouse: b.ownerIsHouse,
          ownerOk: b.ownerConfirmedAt !== null,
          hasCaptain: b.captainUserId !== null,
          captainClash: clashes.has(b.tripBoatId),
          captainName: b.captainUserId === null ? null : b.captainName?.trim() || b.captainEmail || null,
          ownerPayCents: b.ownerPayCents,
          askedAt: b.askedAt,
          dueAt: b.dueAt,
          declinedAt: b.declinedAt,
          declineReason: b.declineReason,
          dateTakenAt: b.dateTakenAt,
        })),
    });
  }
  return out;
}

/** A trip's money as trip_figures keeps it: what the list's Total, Paid, KOS keeps, emblems and Next read. */
export interface StoredTripMoney {
  totalCents: number;
  paidCents: number;
  refundedCents: number;
  clearingCents: number;
  balanceCents: number;
  refundDueCents: number;
  dueDate: LocalDate | null;
  status: PaymentStatus;
  disputed: boolean;
  kosKeepsCents: number;
  /** The zone dueDate was cut in: overdue is judged by today there. */
  timezone: string;
  payLater: boolean;
}

/** These trips' stored money. A trip with no trip_figures row yet is left out. */
export async function loadStoredTripMoney(q: Queryable, tripIds: string[]): Promise<Map<string, StoredTripMoney>> {
  const ids = uniqueIds(tripIds);
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({
      tripId: tripFigures.tripId,
      totalCents: tripFigures.totalCents,
      paidCents: tripFigures.paidCents,
      refundedCents: tripFigures.refundedCents,
      clearingCents: tripFigures.clearingCents,
      balanceCents: tripFigures.balanceCents,
      refundDueCents: tripFigures.refundDueCents,
      dueDate: tripFigures.dueDate,
      status: tripFigures.status,
      disputed: tripFigures.disputed,
      kosKeepsCents: tripFigures.kosKeepsCents,
      timezone: tripFigures.timezone,
      payLater: payLaterSql,
    })
    .from(tripFigures)
    .innerJoin(trips, eq(trips.id, tripFigures.tripId))
    .where(inArray(tripFigures.tripId, ids));
  return new Map(rows.map(({ tripId, ...money }) => [tripId, money]));
}

/** The Filters popover's boats and owners: every boat on a trip or a lead, and their owners. */
export async function listPipelineChoices(
  q: Queryable
): Promise<{ boats: { id: string; name: string }[]; owners: { id: string; name: string }[] }> {
  const used = or(
    exists(q.select({ one: sql`1` }).from(tripBoats).where(eq(tripBoats.boatId, boats.id))),
    exists(q.select({ one: sql`1` }).from(inquiries).where(eq(inquiries.boatId, boats.id)))
  );
  const boatRows = await q
    .select({ id: boats.id, name: boats.name, ownerId: boats.ownerAccountId })
    .from(boats)
    .where(used)
    .orderBy(asc(boats.name));
  const ownerIds = uniqueIds(boatRows.map((b) => b.ownerId).filter((id): id is string => id !== null));
  const owners =
    ownerIds.length === 0
      ? []
      : await q
          .select({ id: ownerAccounts.id, name: ownerAccounts.name })
          .from(ownerAccounts)
          .where(inArray(ownerAccounts.id, ownerIds))
          .orderBy(asc(ownerAccounts.name));
  return { boats: boatRows.map((b) => ({ id: b.id, name: b.name })), owners };
}
