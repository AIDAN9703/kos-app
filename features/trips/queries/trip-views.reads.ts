import {
  and,
  asc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boatExternalCalendarEvents,
  boatExternalCalendars,
  boatRates,
  boats,
  busyTimes,
  captainProfiles,
  customers,
  disputes,
  ownerAccounts,
  ownerPayouts,
  payments,
  refunds,
  tripBoatCrew,
  tripBoats,
  tripCosts,
  tripLines,
  trips,
  users,
} from "@/database/schema";
import { listTimeline, type TimelineItem } from "@/features/history/queries/events.reads";
import type { OwnerTripRow } from "@/features/owner-dashboard/owner.types";
import type { DisputeRow, PaymentRow, RefundRow } from "@/features/payments/payment.types";
import { localDate } from "@/shared/domain/local-time";
import { tripSpan } from "@/shared/domain/trip-dates";
import type { Policy } from "@/shared/domain/policy";
import { formatTripRef } from "@/shared/domain/trip-ref";
import {
  BLOCK_KINDS,
  BOOKED_STAGES,
  HOLD_KINDS,
  MONEY_STAGES,
  type BusyKind,
  type RegionId,
  type TripStage,
} from "@/shared/domain/values";
import { AccessDenied } from "@/shared/lib/errors";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { isUuid } from "@/shared/lib/utils/general-utils";
import {
  payoutHold,
  payoutPosition,
  refundableCents,
  tripMoney,
  type PayoutFact,
  type PayoutHoldFacts,
  type RateFact,
  type TripMoneyFacts,
} from "@/shared/money";
import type { BoardRow, CalendarItem } from "../board.types";
import { attentionFlags } from "../domain/attention";
import { confirmationGaps } from "../domain/confirmation";
import type { MyTripSummary } from "../my-trips.types";
import type { TripEmailData } from "../trip-email.types";
import { BUSY_KIND_LABELS, formatBoatWhen } from "../trip-presentation";
import type { TripBoatRow, TripCostRow, TripLineRow, TripRow } from "../trip.types";
import { captainClashTripBoatIds } from "./trip-boats.reads";
import { loadTripMoneyFacts, payoutHoldFactsFrom } from "./trip-money.reads";
import { staffDraftSql, tripTimezoneSql, uniqueIds } from "./trip-sql";

/**
 * Everything getTripPage needs, read in one place. The door turns it into a
 * TripPageVM with the pure rules (tripMoney, nextStep, attentionFlags,
 * payoutHold) and drops what the viewer may not see.
 */
export interface TripPageData {
  trip: TripRow;
  timezone: string;
  customer: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    userId: string | null;
    smsConsentAt: Date | null;
    smsOptedOutAt: Date | null;
    /** Whose client they are: codes aren't for a broker's own client. */
    brokerId: string | null;
  };
  staff: { userId: string; name: string } | null;
  closedByName: string | null;
  hold: { kind: BusyKind; expiresAt: Date | null } | null;
  boats: (TripBoatRow & {
    boatName: string;
    image: string | null;
    ownerName: string;
    ownerIsHouse: boolean;
    captainName: string | null;
    crew: { userId: string; name: string; role: string | null }[];
    rates: RateFact[];
    importClash: boolean;
    /** The captain is on another trip at this time. */
    captainClash: boolean;
  })[];
  lines: TripLineRow[];
  costs: TripCostRow[];
  moneyFacts: TripMoneyFacts;
  /** Per non-house trip boat: house boats pay no owner. */
  payoutHoldFacts: Map<string, PayoutHoldFacts>;
  payments: (PaymentRow & { recordedByName: string | null })[];
  refunds: (RefundRow & { creditCents: number; decidedByName: string | null })[];
  disputes: DisputeRow[];
  timeline: TimelineItem[];
}

/** Everything getMyTrip needs for the guest's trip page. */
export interface MyTripData {
  trip: TripRow;
  timezone: string;
  boats: (TripBoatRow & {
    boatName: string;
    image: string | null;
    dockInfo: string | null;
    lengthFt: number;
    capacity: number;
    yearBuilt: number | null;
    locationLabel: string | null;
    parkingInfo: string | null;
    fuelIncluded: boolean;
    rules: string | null;
    /** The captain's first name (their name's first word without one); null with no captain. */
    captainFirstName: string | null;
    captainPhoto: string | null;
    captainYears: number | null;
  })[];
  lines: TripLineRow[];
  moneyFacts: TripMoneyFacts;
  payments: PaymentRow[];
  holdExpiresAt: Date | null;
}

/** What the guest's trip link opens. */
function guestTripUrl(tripId: string): string {
  return `${getBaseUrl()}/profile/trips/${tripId}`;
}

/** Names of these users: their display name, else their email. */
async function userNames(q: Queryable, ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = uniqueIds(ids.filter((id): id is string => id !== null));
  if (wanted.length === 0) return new Map();
  const rows = await q
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(inArray(users.id, wanted));
  return new Map(rows.map((r) => [r.id, r.name.trim() || r.email]));
}

/**
 * The trip boats (still on their trip) that clash with an imported calendar
 * event of an enabled calendar, turnaround included on both sides: the same
 * overlap as availability's findImportClashes (5.3).
 */
async function importClashTripBoatIds(q: Queryable, tripBoatIds: string[]): Promise<Set<string>> {
  const ids = uniqueIds(tripBoatIds);
  if (ids.length === 0) return new Set();
  const rows = await q
    .selectDistinct({ id: tripBoats.id })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(
      boatExternalCalendarEvents,
      and(
        eq(boatExternalCalendarEvents.boatId, tripBoats.boatId),
        sql`${boatExternalCalendarEvents.startTime} < ${tripBoats.endsAt} + make_interval(mins => ${boats.turnaroundMinutes})`,
        sql`${boatExternalCalendarEvents.endTime} + make_interval(mins => ${boats.turnaroundMinutes}) > ${tripBoats.startsAt}`
      )
    )
    .innerJoin(
      boatExternalCalendars,
      and(
        eq(boatExternalCalendars.id, boatExternalCalendarEvents.externalCalendarId),
        eq(boatExternalCalendars.syncEnabled, true)
      )
    )
    .where(and(inArray(tripBoats.id, ids), isNull(tripBoats.removedAt)));
  return new Set(rows.map((r) => r.id));
}

/** The busy rows of these trip boats. */
async function tripBusyRows(q: Queryable, tripBoatIds: string[]) {
  const ids = uniqueIds(tripBoatIds);
  if (ids.length === 0) return [];
  return q
    .select({
      tripBoatId: busyTimes.tripBoatId,
      kind: busyTimes.kind,
      expiresAt: busyTimes.expiresAt,
    })
    .from(busyTimes)
    .where(inArray(busyTimes.tripBoatId, ids));
}

/**
 * The trip's hold, from its boats' busy rows (one per boat, normally all one
 * kind): the first boat's kind, and the soonest expiry.
 */
function holdOf(
  boatIdsInOrder: string[],
  rows: { tripBoatId: string | null; kind: BusyKind; expiresAt: Date | null }[]
): { kind: BusyKind; expiresAt: Date | null } | null {
  const mine = boatIdsInOrder
    .map((id) => rows.find((r) => r.tripBoatId === id))
    .filter((r): r is NonNullable<typeof r> => r !== undefined);
  if (mine.length === 0) return null;
  const expiries = mine.map((r) => r.expiresAt).filter((d): d is Date => d !== null);
  const soonest = expiries.reduce<Date | null>(
    (min, d) => (min === null || d.getTime() < min.getTime() ? d : min),
    null
  );
  return { kind: mine[0].kind, expiresAt: soonest };
}

/** SUCCEEDED payments with when they landed and what's still refundable (attentionFlags). */
function landedPayments(facts: TripMoneyFacts) {
  return facts.payments
    .filter((p) => p.state === "SUCCEEDED")
    .map((p) => ({ receivedAt: p.receivedAt, refundableCents: refundableCents(p.id, facts) }));
}

/** How many refunds made in the Stripe Dashboard each trip still has to classify. */
async function refundsToReview(q: Queryable, tripIds: string[]): Promise<Map<string, number>> {
  if (tripIds.length === 0) return new Map();
  const rows = await q
    .select({ tripId: payments.tripId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(and(inArray(payments.tripId, tripIds), eq(refunds.needsReview, true)))
    .groupBy(payments.tripId);
  return new Map(rows.map((r) => [r.tripId, r.n]));
}

/** Board rows for these trip ids, in the same order. Unknown ids are left out. */
export async function getBoardRows(
  q: Queryable,
  ids: string[],
  now: Date,
  policy: Policy
): Promise<BoardRow[]> {
  const wanted = uniqueIds(ids);
  if (wanted.length === 0) return [];
  const tripRows = await q
    .select({
      id: trips.id,
      number: trips.number,
      stage: trips.stage,
      regionId: trips.regionId,
      staffUserId: trips.staffUserId,
      closedAt: trips.closedAt,
      updatedAt: trips.updatedAt,
      customerName: customers.name,
      timezone: tripTimezoneSql,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(inArray(trips.id, wanted));
  const boatRows = await q
    .select({
      id: tripBoats.id,
      tripId: tripBoats.tripId,
      name: boats.name,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      removedAt: tripBoats.removedAt,
      ownerConfirmedAt: tripBoats.ownerConfirmedAt,
      captainUserId: tripBoats.captainUserId,
      ownerPayCents: tripBoats.ownerPayCents,
      ownerIsHouse: ownerAccounts.isHouse,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .where(inArray(tripBoats.tripId, wanted))
    .orderBy(asc(tripBoats.sortOrder), asc(tripBoats.startsAt), asc(tripBoats.id));
  const facts = await loadTripMoneyFacts(q, wanted);
  const busy = await tripBusyRows(
    q,
    boatRows.map((b) => b.id)
  );
  const review = await refundsToReview(q, wanted);
  const clashes = await importClashTripBoatIds(
    q,
    boatRows.map((b) => b.id)
  );
  const names = await userNames(
    q,
    tripRows.map((t) => t.staffUserId)
  );

  const byId = new Map<string, BoardRow>();
  for (const t of tripRows) {
    const f = facts.get(t.id);
    if (!f) continue;
    const all = boatRows.filter((b) => b.tripId === t.id);
    const active = all.filter((b) => b.removedAt === null);
    const money = tripMoney(f, localDate(now, t.timezone));
    const hold = holdOf(
      active.map((b) => b.id),
      busy
    );
    const firstStartAt = tripSpan(active)?.firstStartAt ?? null;
    // House boats pay no owner, so they never wait on an owner pay decision.
    const holdFacts = all
      .filter((b) => !b.ownerIsHouse)
      .map((b) => payoutHoldFactsFrom(f, b.id))
      .filter((h): h is PayoutHoldFacts => h !== null);
    byId.set(t.id, {
      tripId: t.id,
      tripRef: formatTripRef(t.number),
      stage: t.stage,
      customerName: t.customerName,
      boats: active.map((b) => ({ name: b.name, startsAt: b.startsAt, endsAt: b.endsAt })),
      regionId: t.regionId as RegionId | null,
      timezone: t.timezone,
      staffUserId: t.staffUserId,
      staffName: t.staffUserId ? (names.get(t.staffUserId) ?? null) : null,
      totalCents: money.totalCents,
      paidCents: money.paidCents,
      balanceCents: money.balanceCents,
      clearingCents: money.clearingCents,
      paymentStatus: money.status,
      holdExpiresAt: hold?.expiresAt ?? null,
      dueDate: money.dueDate,
      attention: attentionFlags({
        stage: t.stage,
        money,
        gaps: confirmationGaps(
          active.map((b) => ({
            tripBoatId: b.id,
            removedAt: b.removedAt,
            ownerConfirmedAt: b.ownerConfirmedAt,
            captainUserId: b.captainUserId,
          }))
        ),
        firstStartAt,
        holdExpiresAt: hold?.expiresAt ?? null,
        ownerPayMissing: active.some((b) => !b.ownerIsHouse && b.ownerPayCents === null),
        payoutHolds: holdFacts.map((h) => payoutHold(h)),
        refundsNeedingReview: review.get(t.id) ?? 0,
        importClash: active.some((b) => clashes.has(b.id)),
        now,
        policy,
        closedAt: t.closedAt,
        payments: landedPayments(f),
      }),
      updatedAt: t.updatedAt,
    });
  }
  return wanted.map((id) => byId.get(id)).filter((r): r is BoardRow => r !== undefined);
}

export async function getTripPageData(q: Queryable, id: string): Promise<TripPageData | null> {
  if (!isUuid(id)) return null;
  const [head] = await q
    .select({
      trip: getTableColumns(trips),
      timezone: tripTimezoneSql,
      customer: {
        id: customers.id,
        name: customers.name,
        email: customers.email,
        phone: customers.phone,
        userId: customers.userId,
        smsConsentAt: customers.smsConsentAt,
        smsOptedOutAt: customers.smsOptedOutAt,
        brokerId: customers.brokerId,
      },
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(eq(trips.id, id))
    .limit(1);
  if (!head) return null;
  const { trip, timezone, customer } = head;

  const boatRows = await q
    .select({
      ...getTableColumns(tripBoats),
      boatName: boats.name,
      image: boats.mainImage,
      ownerName: ownerAccounts.name,
      ownerIsHouse: ownerAccounts.isHouse,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .where(eq(tripBoats.tripId, id))
    .orderBy(asc(tripBoats.sortOrder), asc(tripBoats.startsAt), asc(tripBoats.id));
  const boatIds = boatRows.map((b) => b.id);
  const crewRows =
    boatIds.length === 0
      ? []
      : await q
          .select({
            tripBoatId: tripBoatCrew.tripBoatId,
            userId: tripBoatCrew.userId,
            role: tripBoatCrew.role,
          })
          .from(tripBoatCrew)
          .where(inArray(tripBoatCrew.tripBoatId, boatIds))
          .orderBy(asc(tripBoatCrew.sortOrder), asc(tripBoatCrew.createdAt));
  const rateRows =
    boatRows.length === 0
      ? []
      : await q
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
          .where(inArray(boatRates.boatId, uniqueIds(boatRows.map((b) => b.boatId))))
          .orderBy(asc(boatRates.sortOrder), asc(boatRates.unit), asc(boatRates.quantity));
  const busy = await tripBusyRows(q, boatIds);
  const clashes = await importClashTripBoatIds(q, boatIds);
  const captainClashes = await captainClashTripBoatIds(q, boatIds);
  const lines = await q
    .select()
    .from(tripLines)
    .where(eq(tripLines.tripId, id))
    .orderBy(asc(tripLines.sortOrder), asc(tripLines.createdAt), asc(tripLines.id));
  const costs = await q
    .select()
    .from(tripCosts)
    .where(eq(tripCosts.tripId, id))
    .orderBy(asc(tripCosts.createdAt), asc(tripCosts.id));
  const moneyFacts = (await loadTripMoneyFacts(q, [id])).get(id);
  if (!moneyFacts) return null;
  const paymentRows = await q
    .select()
    .from(payments)
    .where(eq(payments.tripId, id))
    .orderBy(asc(payments.createdAt));
  const refundRows = await q
    .select({ ...getTableColumns(refunds) })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(eq(payments.tripId, id))
    .orderBy(asc(refunds.createdAt));
  const disputeRows = await q
    .select({ ...getTableColumns(disputes) })
    .from(disputes)
    .innerJoin(payments, eq(payments.id, disputes.paymentId))
    .where(eq(payments.tripId, id))
    .orderBy(asc(disputes.openedAt));
  const timeline = await listTimeline(q, { tripId: id });
  const names = await userNames(q, [
    trip.staffUserId,
    trip.closedByUserId,
    ...boatRows.map((b) => b.captainUserId),
    ...crewRows.map((c) => c.userId),
    ...paymentRows.map((p) => p.recordedByUserId),
    ...refundRows.map((r) => r.decidedByUserId),
  ]);
  const name = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);

  const payoutHoldFacts = new Map<string, PayoutHoldFacts>();
  for (const b of boatRows) {
    if (b.ownerIsHouse) continue; // no owner to pay, so no payout hold
    const h = payoutHoldFactsFrom(moneyFacts, b.id);
    if (h) payoutHoldFacts.set(b.id, h);
  }
  const activeIds = boatRows.filter((b) => b.removedAt === null).map((b) => b.id);

  return {
    trip,
    timezone,
    customer,
    staff: trip.staffUserId
      ? { userId: trip.staffUserId, name: name(trip.staffUserId) ?? "" }
      : null,
    closedByName: name(trip.closedByUserId),
    hold: holdOf(activeIds, busy),
    boats: boatRows.map((b) => ({
      ...b,
      captainName: name(b.captainUserId),
      crew: crewRows
        .filter((c) => c.tripBoatId === b.id)
        .map((c) => ({ userId: c.userId, name: name(c.userId) ?? "", role: c.role })),
      rates: rateRows.filter((r) => r.boatId === b.boatId).map(({ boatId: _b, ...r }) => r),
      importClash: clashes.has(b.id),
      captainClash: captainClashes.has(b.id),
    })),
    lines,
    costs,
    moneyFacts,
    payoutHoldFacts,
    payments: paymentRows.map((p) => ({ ...p, recordedByName: name(p.recordedByUserId) })),
    refunds: refundRows.map((r) => ({
      ...r,
      // The credit line is ≤ 0; the page shows how much the refund lowered the price.
      creditCents:
        0 -
        (lines.find((l) => l.kind === "REFUND_CREDIT" && l.refundId === r.id)?.amountCents ?? 0),
      decidedByName: name(r.decidedByUserId),
    })),
    disputes: disputeRows,
    timeline,
  };
}

/** The boat filters of a calendar, on the boat table. */
function calendarBoatFilter(f: {
  boatIds?: string[];
  regionId?: RegionId;
  ownerAccountIds?: string[];
}): SQL | undefined {
  // An empty list matches nothing (drizzle renders it as false).
  return and(
    f.boatIds ? inArray(boats.id, f.boatIds.filter(isUuid)) : undefined,
    f.regionId ? eq(boats.regionId, f.regionId) : undefined,
    f.ownerAccountIds ? inArray(boats.ownerAccountId, f.ownerAccountIds.filter(isUuid)) : undefined
  );
}

// Requested: only while the owner's ask holds the date (PORTALS 7.5); a request with no hold isn't on it.
const CALENDAR_TRIP_STAGES: TripStage[] = ["REQUESTED", "QUOTED", "RESERVED", "CONFIRMED", "COMPLETED"];

/**
 * Trips, holds, blocks and imported events in the range, by start. Booked
 * trips show as TRIP (completed ones too, after their busy row is swept); a
 * Quoted trip, or a Requested one whose owner is asked, shows as HOLD while
 * its hold lasts (`ownerAsked` while the ask is open); a hidden Instant Book
 * trip shows only as busy time, with no trip or guest on it.
 */
export async function listCalendar(
  q: Queryable,
  range: { from: Date; to: Date },
  f: { boatIds?: string[]; regionId?: RegionId; ownerAccountIds?: string[] }
): Promise<CalendarItem[]> {
  const boatFilter = calendarBoatFilter(f);
  const tripRows = await q
    .select({
      tripBoatId: tripBoats.id,
      tripId: trips.id,
      number: trips.number,
      stage: trips.stage,
      hidden: trips.hiddenUntilPaid,
      customerName: customers.name,
      boatId: boats.id,
      boatName: boats.name,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      busyKind: busyTimes.kind,
      busyExpiresAt: busyTimes.expiresAt,
      ownerAskedAt: tripBoats.ownerAskedAt,
      ownerConfirmedAt: tripBoats.ownerConfirmedAt,
      ownerDeclinedAt: tripBoats.ownerDeclinedAt,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .leftJoin(busyTimes, eq(busyTimes.tripBoatId, tripBoats.id))
    .where(
      and(
        isNull(tripBoats.removedAt),
        inArray(trips.stage, CALENDAR_TRIP_STAGES),
        lt(tripBoats.startsAt, range.to),
        gt(tripBoats.endsAt, range.from),
        boatFilter
      )
    );
  const blockRows = await q
    .select({
      id: busyTimes.id,
      kind: busyTimes.kind,
      note: busyTimes.note,
      boatId: boats.id,
      boatName: boats.name,
      startsAt: busyTimes.startsAt,
      endsAt: busyTimes.endsAt,
    })
    .from(busyTimes)
    .innerJoin(boats, eq(boats.id, busyTimes.boatId))
    .where(
      and(
        inArray(busyTimes.kind, [...BLOCK_KINDS]),
        lt(busyTimes.startsAt, range.to),
        gt(busyTimes.endsAt, range.from),
        boatFilter
      )
    );
  const importRows = await q
    .select({
      id: boatExternalCalendarEvents.id,
      summary: boatExternalCalendarEvents.summary,
      boatId: boats.id,
      boatName: boats.name,
      startsAt: boatExternalCalendarEvents.startTime,
      endsAt: boatExternalCalendarEvents.endTime,
    })
    .from(boatExternalCalendarEvents)
    .innerJoin(
      boatExternalCalendars,
      and(
        eq(boatExternalCalendars.id, boatExternalCalendarEvents.externalCalendarId),
        eq(boatExternalCalendars.syncEnabled, true)
      )
    )
    .innerJoin(boats, eq(boats.id, boatExternalCalendarEvents.boatId))
    .where(
      and(
        lt(boatExternalCalendarEvents.startTime, range.to),
        gt(boatExternalCalendarEvents.endTime, range.from),
        boatFilter
      )
    );

  const items: CalendarItem[] = [];
  const nowMs = Date.now();
  for (const r of tripRows) {
    const booked = BOOKED_STAGES.includes(r.stage);
    const liveHold =
      r.busyKind !== null && (r.busyExpiresAt === null || r.busyExpiresAt.getTime() > nowMs);
    if (!booked && !liveHold) continue;
    const ref = formatTripRef(r.number);
    items.push({
      kind: booked ? "TRIP" : "HOLD",
      id: r.tripBoatId,
      tripId: r.hidden ? null : r.tripId,
      tripRef: r.hidden ? null : ref,
      boatId: r.boatId,
      boatName: r.boatName,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      stage: r.hidden ? null : r.stage,
      busyKind: r.busyKind,
      label: r.hidden ? "Checkout in progress" : `${ref} · ${r.customerName}`,
      ownerAsked:
        !booked && r.ownerAskedAt !== null && r.ownerConfirmedAt === null && r.ownerDeclinedAt === null,
    });
  }
  for (const b of blockRows) {
    items.push({
      kind: "BLOCK",
      id: b.id,
      tripId: null,
      tripRef: null,
      boatId: b.boatId,
      boatName: b.boatName,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      stage: null,
      busyKind: b.kind,
      label: b.note ? `${BUSY_KIND_LABELS[b.kind]}: ${b.note}` : BUSY_KIND_LABELS[b.kind],
    });
  }
  for (const e of importRows) {
    items.push({
      kind: "IMPORTED",
      id: e.id,
      tripId: null,
      tripRef: null,
      boatId: e.boatId,
      boatName: e.boatName,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      stage: null,
      busyKind: null,
      label: e.summary?.trim() || "Booked elsewhere",
    });
  }
  return items.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/**
 * The guest's trips, newest first. Left out: hidden Instant Book trips (still
 * in checkout) and the team's unsent drafts.
 */
export async function listGuestTrips(q: Queryable, customerId: string): Promise<MyTripSummary[]> {
  if (!isUuid(customerId)) return [];
  const tripRows = await q
    .select({ id: trips.id, number: trips.number, stage: trips.stage, timezone: tripTimezoneSql })
    .from(trips)
    .where(
      and(
        eq(trips.customerId, customerId),
        eq(trips.hiddenUntilPaid, false),
        not(staffDraftSql)
      )
    );
  if (tripRows.length === 0) return [];
  const ids = tripRows.map((t) => t.id);
  const boatRows = await q
    .select({
      tripId: tripBoats.tripId,
      name: boats.name,
      image: boats.mainImage,
      startsAt: tripBoats.startsAt,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(and(inArray(tripBoats.tripId, ids), isNull(tripBoats.removedAt)))
    .orderBy(asc(tripBoats.startsAt), asc(tripBoats.sortOrder));
  const facts = await loadTripMoneyFacts(q, ids);
  const now = new Date();
  const out: MyTripSummary[] = [];
  for (const t of tripRows) {
    const f = facts.get(t.id);
    if (!f) continue;
    const first = boatRows.find((b) => b.tripId === t.id);
    const money = tripMoney(f, localDate(now, t.timezone));
    out.push({
      tripId: t.id,
      tripRef: formatTripRef(t.number),
      stage: t.stage,
      boatName: first?.name ?? "",
      image: first?.image ?? null,
      startsAt: first?.startsAt ?? null,
      timezone: t.timezone,
      totalCents: money.totalCents,
      balanceCents: money.balanceCents,
      paymentStatus: money.status,
      dueDate: money.dueDate,
    });
  }
  return out.sort((a, b) => (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0));
}

/**
 * The trip only when it belongs to this customer. A hidden Instant Book trip
 * is included: it's the guest's own, back from checkout before Stripe's news.
 */
export async function getGuestTripData(
  q: Queryable,
  tripId: string,
  customerId: string
): Promise<MyTripData | null> {
  if (!isUuid(tripId) || !isUuid(customerId)) return null;
  const [head] = await q
    .select({ trip: getTableColumns(trips), timezone: tripTimezoneSql })
    .from(trips)
    .where(and(eq(trips.id, tripId), eq(trips.customerId, customerId)))
    .limit(1);
  if (!head) return null;
  // The captain as a guest may see them: the first name, photo and years, never the
  // phone or the last name (the first name is worked out here, so no last name leaves).
  const boatRows = await q
    .select({
      ...getTableColumns(tripBoats),
      boatName: boats.name,
      image: boats.mainImage,
      dockInfo: boats.dockInfo,
      lengthFt: boats.lengthFt,
      capacity: boats.capacity,
      yearBuilt: boats.yearBuilt,
      locationLabel: boats.locationLabel,
      parkingInfo: boats.parkingInfo,
      fuelIncluded: boats.fuelIncluded,
      rules: boats.rules,
      captainFirstName: sql<
        string | null
      >`coalesce(nullif(trim(${users.firstName}), ''), split_part(trim(${users.name}), ' ', 1))`,
      captainPhoto: users.profileImage,
      captainYears: captainProfiles.yearsExperience,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .leftJoin(users, eq(users.id, tripBoats.captainUserId))
    .leftJoin(captainProfiles, eq(captainProfiles.userId, tripBoats.captainUserId))
    .where(and(eq(tripBoats.tripId, tripId), isNull(tripBoats.removedAt)))
    .orderBy(asc(tripBoats.sortOrder), asc(tripBoats.startsAt), asc(tripBoats.id));
  const lines = await q
    .select()
    .from(tripLines)
    .where(eq(tripLines.tripId, tripId))
    .orderBy(asc(tripLines.sortOrder), asc(tripLines.createdAt), asc(tripLines.id));
  const moneyFacts = (await loadTripMoneyFacts(q, [tripId])).get(tripId);
  if (!moneyFacts) return null;
  const paymentRows = await q
    .select()
    .from(payments)
    .where(eq(payments.tripId, tripId))
    .orderBy(asc(payments.createdAt));
  const busy = await tripBusyRows(
    q,
    boatRows.map((b) => b.id)
  );
  const hold = holdOf(
    boatRows.map((b) => b.id),
    busy
  );
  return {
    trip: head.trip,
    timezone: head.timezone,
    boats: boatRows,
    lines,
    moneyFacts,
    payments: paymentRows,
    holdExpiresAt: hold && HOLD_KINDS.some((k) => k === hold.kind) ? hold.expiresAt : null,
  };
}

/** Not booked yet: an owner sees these once asked or answered (PORTALS 4.1, Requests). */
const ASK_STAGES: TripStage[] = ["REQUESTED", "QUOTED"];

/**
 * Owner portal rows: date, time, boat, the guest's name, guest count and
 * occasion, and the owner's answer (A2: the contact and price are on the
 * charter page). A MANAGER gets no owner pay or payouts. Booked and cancelled
 * trips, and asks (a Requested or Quoted trip the owner was asked about or
 * answered: ownerOnCharter), never a dropped boat or a hidden trip.
 */
export async function listOwnerTripBoats(
  q: Queryable,
  ownerAccountIds: string[],
  f: { role: "OWNER" | "MANAGER"; from?: Date; to?: Date; boatId?: string }
): Promise<OwnerTripRow[]> {
  const owners = uniqueIds(ownerAccountIds).filter(isUuid);
  if (owners.length === 0) return [];
  const rows = await q
    .select({
      tripBoatId: tripBoats.id,
      number: trips.number,
      stage: trips.stage,
      boatId: tripBoats.boatId,
      boatName: boats.name,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      timezone: tripTimezoneSql,
      guestName: customers.name,
      guestCount: tripBoats.guestCount,
      occasion: trips.occasion,
      ownerAccountId: tripBoats.ownerAccountId,
      ownerPayCents: tripBoats.ownerPayCents,
      askedAt: tripBoats.ownerAskedAt,
      dueAt: tripBoats.ownerAnswerDueAt,
      confirmedAt: tripBoats.ownerConfirmedAt,
      declinedAt: tripBoats.ownerDeclinedAt,
      via: tripBoats.ownerAnsweredVia,
      declineReason: tripBoats.ownerDeclineReason,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(
      and(
        inArray(tripBoats.ownerAccountId, owners),
        isNull(tripBoats.removedAt),
        eq(trips.hiddenUntilPaid, false),
        or(
          inArray(trips.stage, MONEY_STAGES),
          and(
            inArray(trips.stage, ASK_STAGES),
            or(isNotNull(tripBoats.ownerAskedAt), isNotNull(tripBoats.ownerAnsweredVia))
          )
        ),
        f.from ? gt(tripBoats.endsAt, f.from) : undefined,
        f.to ? lt(tripBoats.startsAt, f.to) : undefined,
        f.boatId && isUuid(f.boatId) ? eq(tripBoats.boatId, f.boatId) : undefined
      )
    )
    .orderBy(asc(tripBoats.startsAt));
  const seesMoney = f.role === "OWNER";
  const payoutRows =
    seesMoney && rows.length > 0
      ? await q
          .select({
            tripBoatId: ownerPayouts.tripBoatId,
            id: ownerPayouts.id,
            ownerAccountId: ownerPayouts.ownerAccountId,
            amountCents: ownerPayouts.amountCents,
            reversedCents: ownerPayouts.reversedCents,
            method: ownerPayouts.method,
            status: ownerPayouts.status,
            paymentId: ownerPayouts.paymentId,
          })
          .from(ownerPayouts)
          .where(
            inArray(
              ownerPayouts.tripBoatId,
              rows.map((r) => r.tripBoatId)
            )
          )
      : [];
  return rows.map((r) => {
    const facts: PayoutFact[] = payoutRows
      .filter((p) => p.tripBoatId === r.tripBoatId)
      .map(({ tripBoatId: _t, ...p }) => p);
    return {
      tripBoatId: r.tripBoatId,
      tripRef: formatTripRef(r.number),
      stage: r.stage,
      boatId: r.boatId,
      boatName: r.boatName,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      timezone: r.timezone,
      guestName: r.guestName,
      guestCount: r.guestCount,
      occasion: r.occasion,
      ownerPayCents: seesMoney ? r.ownerPayCents : null,
      payout: seesMoney
        ? payoutPosition({
            ownerPayCents: r.ownerPayCents,
            currentOwnerAccountId: r.ownerAccountId,
            rows: facts,
          })
        : null,
      answer: {
        askedAt: r.askedAt,
        dueAt: r.dueAt,
        confirmedAt: r.confirmedAt,
        declinedAt: r.declinedAt,
        via: r.via,
        declineReason: r.declineReason,
      },
    };
  });
}

/**
 * What every trip email and text reads. The money is as of `now` (a use
 * case passes ctx.now) in the trip's zone. AccessDenied (404) when there's no
 * such trip.
 */
export async function getTripEmailData(
  q: Queryable,
  tripId: string,
  now: Date = new Date()
): Promise<TripEmailData> {
  const [head] = isUuid(tripId)
    ? await q
        .select({
          number: trips.number,
          stage: trips.stage,
          occasion: trips.occasion,
          timezone: tripTimezoneSql,
          customerName: customers.name,
          customerEmail: customers.email,
          customerPhone: customers.phone,
        })
        .from(trips)
        .innerJoin(customers, eq(customers.id, trips.customerId))
        .where(eq(trips.id, tripId))
        .limit(1)
    : [];
  if (!head) throw new AccessDenied("That trip doesn't exist.", 404);
  const boatRows = await q
    .select({
      tripBoatId: tripBoats.id,
      name: boats.name,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      dockInfo: boats.dockInfo,
      parkingInfo: boats.parkingInfo,
      pickupLocation: tripBoats.pickupLocation,
      guestCount: tripBoats.guestCount,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(and(eq(tripBoats.tripId, tripId), isNull(tripBoats.removedAt)))
    .orderBy(asc(tripBoats.sortOrder), asc(tripBoats.startsAt), asc(tripBoats.id));
  const lines = await q
    .select({ label: tripLines.label, amountCents: tripLines.amountCents })
    .from(tripLines)
    .where(eq(tripLines.tripId, tripId))
    .orderBy(asc(tripLines.sortOrder), asc(tripLines.createdAt), asc(tripLines.id));
  const facts = (await loadTripMoneyFacts(q, [tripId])).get(tripId);
  if (!facts) throw new AccessDenied("That trip doesn't exist.", 404);
  // Boarding details and parking can hold a gate code: only once the trip is booked.
  const isBooked = BOOKED_STAGES.includes(head.stage);
  return {
    tripId,
    tripRef: formatTripRef(head.number),
    customerName: head.customerName,
    customerEmail: head.customerEmail,
    customerPhone: head.customerPhone,
    tripUrl: guestTripUrl(tripId),
    boats: boatRows.map((b) => ({
      tripBoatId: b.tripBoatId,
      name: b.name,
      localWhen: formatBoatWhen(b.startsAt, b.endsAt, head.timezone, { zone: true }),
      dockInfo: isBooked ? b.dockInfo : null,
      parkingInfo: isBooked ? b.parkingInfo : null,
      pickupLocation: b.pickupLocation,
      guestCount: b.guestCount,
    })),
    lines,
    money: tripMoney(facts, localDate(now, head.timezone)),
    occasion: head.occasion,
    timezone: head.timezone,
  };
}
