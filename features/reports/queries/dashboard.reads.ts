import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boats,
  customers,
  inquiries,
  regions,
  tripBoats,
  trips,
} from "@/database/schema";
import { replyDueAt } from "@/features/inquiries/domain/inquiry-status";
import type { StaffScope } from "@/features/inquiries/inquiry.types";
import { failedOwnerPayouts } from "@/features/owner-payouts/queries/payouts.reads";
import type { BoardRow } from "@/features/trips/board.types";
import type { AttentionFlag } from "@/features/trips/domain/attention";
import { loadTripMoneyFacts, payoutHoldFactsFrom } from "@/features/trips/queries/trip-money.reads";
import { DEFAULT_TIMEZONE, tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import { localDate, type LocalDate } from "@/shared/domain/local-time";
import { RULES, type Policy } from "@/shared/domain/policy";
import { formatTripRef } from "@/shared/domain/trip-ref";
import {
  BOOKED_STAGES,
  OPEN_STAGES,
  type BookedVia,
  type RegionId,
  type TripStage,
} from "@/shared/domain/values";
import { payoutHold, sumCents, type Cents, type TripMoneyFacts } from "@/shared/money";
import {
  byUrgency,
  cancellationSuggestions,
  monthOf,
  monthsEndingWith,
  monthStart,
  nextMonth,
  outstanding,
  kosKeepsByBoat,
  sailFigures,
  tripAttention,
  suggestedPayWords,
} from "./report-figures";

/**
 * The desk dashboard's reads (rules 6.8 and 15). Every figure is worked out
 * by shared/money from loadTripMoneyFacts, the one loader of money facts, so
 * the desk agrees with the board and the trip page. SQL only picks the trips.
 * - Months are sail months: the month the trip's first boat starts, in the
 *   trip's time zone (15.1, 15.4). Regions and zones are the trip's own, as
 *   the board reads them (tripTimezoneSql).
 * - Booked = BOOKED_STAGES (Reserved, Confirmed, Completed). A Cancelled
 *   trip adds what KOS kept (15.3) to KOS keeps, never to booked.
 * - Hidden Instant Book trips (still in checkout) are in no list or figure.
 */

/** The desk's headline numbers for the current sail month (region-local). */
export interface DeskNumbers {
  /** "YYYY-MM". */
  month: string;
  /** Booked = BOOKED_STAGES, by the month the trip sails. */
  bookedCents: number;
  bookedTrips: number;
  kosKeepsCents: number;
  owed: { trips: number; dueCents: number };
}

/** One line of Needs attention. */
export interface AttentionItem {
  flag: AttentionFlag | "INQUIRY_REPLY_DUE" | "INSURANCE_EXPIRING" | "PAYOUT_PROBLEM";
  label: string;
  href: string;
  at: Date;
  tripId?: string;
  inquiryId?: string;
  boatId?: string;
}

const DAY_MS = 86_400_000;
/** Stages that sail into a month's figures: booked, and cancelled for what KOS kept. */
const SAIL_STAGES: readonly TripStage[] = [...BOOKED_STAGES, "CANCELLED"];

const daysFrom = (at: Date, days: number) => new Date(at.getTime() + days * DAY_MS);

/** When it sails: the first start of the boats still on it, else of any boat (all dropped). */
const firstStart = sql`(
  select coalesce(min(tb.starts_at) filter (where tb.removed_at is null), min(tb.starts_at))
  from trip_boat tb where tb.trip_id = ${trips.id})`;

/** A broker's rows: their own and the unassigned ones (section 9). An admin's: all. */
function tripScope(scope: StaffScope | undefined): SQL | undefined {
  if (!scope || scope.viewAll) return undefined;
  return or(eq(trips.staffUserId, scope.userId), isNull(trips.staffUserId));
}

export interface ReportTrip {
  id: string;
  number: number;
  stage: TripStage;
  bookedVia: BookedVia;
  createdAt: Date;
  regionId: RegionId | null;
  timezone: string;
  customerName: string;
  firstStartAt: Date | null;
}

/** The trips a report reads, never a hidden one. */
async function reportTrips(
  q: Queryable,
  f: {
    stages?: readonly TripStage[];
    startsFrom?: Date;
    startsBefore?: Date;
    regionId?: RegionId;
    scope?: StaffScope;
    where?: SQL;
  }
): Promise<ReportTrip[]> {
  const rows = await q
    .select({
      id: trips.id,
      number: trips.number,
      stage: trips.stage,
      bookedVia: trips.bookedVia,
      createdAt: trips.createdAt,
      regionId: trips.regionId,
      timezone: tripTimezoneSql,
      customerName: customers.name,
      firstStartAt: sql`${firstStart}`.mapWith(tripBoats.startsAt),
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(
      and(
        eq(trips.hiddenUntilPaid, false),
        f.stages ? inArray(trips.stage, [...f.stages]) : undefined,
        f.startsFrom ? sql`${firstStart} >= ${f.startsFrom}` : undefined,
        f.startsBefore ? sql`${firstStart} < ${f.startsBefore}` : undefined,
        f.regionId ? eq(trips.regionId, f.regionId) : undefined,
        tripScope(f.scope),
        f.where
      )
    )
    .orderBy(asc(trips.number));
  return rows.map((r) => ({
    ...r,
    regionId: r.regionId as RegionId | null,
    firstStartAt: (r.firstStartAt as Date | null) ?? null,
  }));
}

/** The trips with their money facts (a trip with none is left out). */
async function withFacts(
  q: Queryable,
  list: ReportTrip[]
): Promise<{ trip: ReportTrip; facts: TripMoneyFacts }[]> {
  if (list.length === 0) return [];
  const facts = await loadTripMoneyFacts(
    q,
    list.map((t) => t.id)
  );
  return list.flatMap((trip) => {
    const f = facts.get(trip.id);
    return f ? [{ trip, facts: f }] : [];
  });
}

/** The zone a report's own month is read in: the filter region's, else the home zone (Miami's). */
async function reportTimezone(q: Queryable, regionId: RegionId | undefined): Promise<string> {
  if (!regionId) return DEFAULT_TIMEZONE;
  const [row] = await q
    .select({ timezone: regions.timezone })
    .from(regions)
    .where(eq(regions.id, regionId));
  return row?.timezone ?? DEFAULT_TIMEZONE;
}

/**
 * Trips that sail in the given months (each in its own zone), booked or
 * cancelled, and that `keep` accepts. SQL takes a two-day margin either
 * side, since zones differ; money facts load only for the trips kept.
 */
export async function sailingIn(
  q: Queryable,
  months: string[],
  timezone: string,
  regionId: RegionId | undefined,
  keep: (trip: ReportTrip, month: string) => boolean = () => true
): Promise<{ trip: ReportTrip; facts: TripMoneyFacts; month: string }[]> {
  const wanted = new Set(months);
  const candidates = await reportTrips(q, {
    stages: SAIL_STAGES,
    startsFrom: daysFrom(monthStart(months[0], timezone), -2),
    startsBefore: daysFrom(monthStart(nextMonth(months[months.length - 1]), timezone), 2),
    regionId,
  });
  const inMonths = candidates.flatMap((trip) => {
    const month = trip.firstStartAt ? monthOf(trip.firstStartAt, trip.timezone) : null;
    return month && wanted.has(month) && keep(trip, month) ? [{ trip, month }] : [];
  });
  const loaded = await withFacts(
    q,
    inMonths.map((t) => t.trip)
  );
  const monthById = new Map(inMonths.map((t) => [t.trip.id, t.month]));
  return loaded.map((t) => ({ ...t, month: monthById.get(t.trip.id) as string }));
}

/** Booked trips that sail in the current month, in each trip's own zone. */
async function sailingThisMonth(q: Queryable, now: Date, regionId: RegionId | undefined) {
  const timezone = await reportTimezone(q, regionId);
  const month = monthOf(now, timezone);
  // A margin month either side: a trip far east or west can be in "this month" a day early or late.
  const window = monthsEndingWith(nextMonth(month), 3);
  const sailing = await sailingIn(
    q,
    window,
    timezone,
    regionId,
    (trip, tripMonth) => tripMonth === monthOf(now, trip.timezone)
  );
  return { month, trips: sailing };
}

/** Every booked trip that still owes money, most urgent first (no lookback limit). */
async function balancesOwed(q: Queryable, now: Date, regionId: RegionId | undefined) {
  const candidates = await withFacts(q, await reportTrips(q, { stages: BOOKED_STAGES, regionId }));
  const owed = candidates.flatMap(({ trip, facts }) => {
    const o = outstanding(facts, localDate(now, trip.timezone));
    return o
      ? [
          {
            tripId: trip.id,
            tripRef: formatTripRef(trip.number),
            customerName: trip.customerName,
            timezone: trip.timezone,
            ...o,
          },
        ]
      : [];
  });
  return owed.sort(byUrgency);
}

/** The desk's headline chips for the current sail month, for one region or all. */
export async function deskNumbers(
  q: Queryable,
  now: Date,
  regionId?: RegionId
): Promise<DeskNumbers> {
  const { month, trips: sailing } = await sailingThisMonth(q, now, regionId);
  const figures = sailing.map((t) => sailFigures(t.facts));
  const owed = await balancesOwed(q, now, regionId);
  return {
    month,
    bookedCents: sumCents(figures.map((f) => f.bookedCents)),
    bookedTrips: figures.filter((f) => f.booked).length,
    kosKeepsCents: sumCents(figures.map((f) => f.kosKeepsCents)),
    owed: { trips: owed.length, dueCents: sumCents(owed.map((o) => o.balanceCents)) },
  };
}

/**
 * Booked value, KOS keeps and booked trips per sail month and region, for
 * the last `months` months up to this one, oldest first. Every month has a
 * row for each active region (or the filtered one), zeros included, so a
 * chart has no holes; trips with no region get their own rows (regionId null).
 */
export async function monthlyFigures(
  q: Queryable,
  months: number,
  now: Date,
  regionId?: RegionId
): Promise<
  {
    month: string;
    regionId: RegionId | null;
    bookedCents: number;
    kosKeepsCents: number;
    trips: number;
  }[]
> {
  const span = Math.min(36, Math.max(1, Math.floor(months)));
  const timezone = await reportTimezone(q, regionId);
  const window = monthsEndingWith(monthOf(now, timezone), span);
  const sailing = await sailingIn(q, window, timezone, regionId);

  const regionOrder: (RegionId | null)[] = regionId
    ? [regionId]
    : (
        await q
          .select({ id: regions.id })
          .from(regions)
          .where(eq(regions.isActive, true))
          .orderBy(asc(regions.sortOrder), asc(regions.id))
      ).map((r) => r.id as RegionId);
  type Bucket = {
    month: string;
    regionId: RegionId | null;
    booked: Cents[];
    kosKeeps: Cents[];
    trips: number;
  };
  const buckets = new Map<string, Bucket>();
  const bucket = (month: string, region: RegionId | null): Bucket => {
    const key = `${month}|${region ?? ""}`;
    let b = buckets.get(key);
    if (!b) {
      b = { month, regionId: region, booked: [], kosKeeps: [], trips: 0 };
      buckets.set(key, b);
    }
    return b;
  };
  for (const month of window) for (const region of regionOrder) bucket(month, region);
  for (const { trip, facts, month } of sailing) {
    const s = sailFigures(facts);
    const b = bucket(month, trip.regionId);
    b.booked.push(s.bookedCents);
    b.kosKeeps.push(s.kosKeepsCents);
    if (s.booked) b.trips += 1;
  }

  const rank = (r: RegionId | null) => {
    const i = regionOrder.indexOf(r);
    return i === -1 ? regionOrder.length : i;
  };
  return [...buckets.values()]
    .sort((a, b) =>
      a.month === b.month ? rank(a.regionId) - rank(b.regionId) : a.month < b.month ? -1 : 1
    )
    .map((b) => ({
      month: b.month,
      regionId: b.regionId,
      bookedCents: sumCents(b.booked),
      kosKeepsCents: sumCents(b.kosKeeps),
      trips: b.trips,
    }));
}

/** Booked trips that still owe money, overdue first, then by due date. */
export async function outstandingBalances(
  q: Queryable,
  now: Date
): Promise<
  {
    tripId: string;
    tripRef: string;
    customerName: string;
    balanceCents: number;
    dueDate: LocalDate | null;
    /** In the trip's zone (`timezone`). */
    overdue: boolean;
    timezone: string;
  }[]
> {
  return balancesOwed(q, now, undefined);
}

/**
 * The suggested owner pay on each cancelled trip whose Needs attention line
 * asks for an owner pay decision (risk 15), with the boats' names. Admins
 * only: brokers never see owner pay.
 */
async function suggestedOwnerPay(
  q: Queryable,
  rows: BoardRow[]
): Promise<Map<string, { boatName: string; cents: Cents }[]>> {
  const out = new Map<string, { boatName: string; cents: Cents }[]>();
  const tripIds = rows
    .filter((r) => r.stage === "CANCELLED" && r.attention.includes("OWNER_PAY_DECISION"))
    .map((r) => r.tripId);
  if (tripIds.length === 0) return out;
  const facts = await loadTripMoneyFacts(q, tripIds);
  const boatRows = await q
    .select({ id: tripBoats.id, name: boats.name })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(inArray(tripBoats.tripId, tripIds));
  const names = new Map(boatRows.map((b) => [b.id, b.name]));
  for (const [tripId, f] of facts) {
    const waiting = new Set(
      f.boats
        .filter((b) => {
          const hold = payoutHoldFactsFrom(f, b.tripBoatId);
          return hold !== null && payoutHold(hold) === "CANCELLED_AWAITING_DECISION";
        })
        .map((b) => b.tripBoatId)
    );
    const list = cancellationSuggestions(f, waiting).map((s) => ({
      boatName: names.get(s.tripBoatId) ?? "a boat",
      cents: s.cents,
    }));
    if (list.length > 0) out.set(tripId, list);
  }
  return out;
}

/** Trips that can carry a board flag, at any age (see needsAttention). */
const flaggable = sql`(${inArray(trips.stage, [...OPEN_STAGES, "COMPLETED", "CANCELLED"])}
  or exists (select 1 from payment p where p.trip_id = ${trips.id} and p.state = 'SUCCEEDED')
  or exists (select 1 from trip_boat tb where tb.trip_id = ${trips.id} and tb.removed_at is not null)
  or exists (select 1 from payment p join dispute d on d.payment_id = p.id
             where p.trip_id = ${trips.id} and d.status = 'OPEN')
  or exists (select 1 from payment p join refund r on r.payment_id = p.id
             where p.trip_id = ${trips.id} and r.needs_review))`;

/**
 * The board rows of every trip in scope with at least one attention flag
 * (attentionFlags, read through getBoardRows, so the board and Needs you
 * agree). With `economics`, an owner pay decision after a cancellation gets
 * the suggested owner pay ("suggested $450.00").
 */
export async function flaggedTrips(
  q: Queryable,
  scope: StaffScope,
  now: Date,
  policy: Policy,
  economics: boolean
): Promise<{ row: BoardRow; ownerPaySuggestion: string | null }[]> {
  const candidates = await q
    .select({ id: trips.id })
    .from(trips)
    .where(and(eq(trips.hiddenUntilPaid, false), tripScope(scope), flaggable));
  if (candidates.length === 0) return [];
  const rows = await getBoardRows(
    q,
    candidates.map((c) => c.id),
    now,
    policy
  );
  const flagged = rows.filter((r) => r.attention.length > 0);
  const suggested = await suggestedOwnerPay(q, economics ? flagged : []);
  return flagged.map((row) => {
    const pay = suggested.get(row.tripId);
    return { row, ownerPaySuggestion: pay ? suggestedPayWords(pay) : null };
  });
}

/** Live boats whose insurance runs out within 30 days, or has (3.7). */
export async function insuranceExpiring(
  q: Queryable,
  now: Date
): Promise<{ boatId: string; boatName: string; expiresAt: Date }[]> {
  const rows = await q
    .select({ id: boats.id, name: boats.name, expiry: boats.insuranceExpiry })
    .from(boats)
    .where(
      and(
        eq(boats.active, true),
        isNotNull(boats.insuranceExpiry),
        lt(boats.insuranceExpiry, daysFrom(now, RULES.insuranceReminderDays))
      )
    );
  return rows.map((b) => ({ boatId: b.id, boatName: b.name, expiresAt: b.expiry as Date }));
}

/**
 * Everything that needs a person, soonest first (`at` is the moment each is
 * about: a deadline, a start, an expiry). The assistant's list; Today and
 * the bell read Needs you (needs-you.reads.ts), built from the same pieces.
 * - Trip flags: flaggedTrips. For admins, an owner pay decision after a
 *   cancellation shows the suggested owner pay.
 * - INQUIRY_REPLY_DUE: new inquiries nobody has replied to, and guest
 *   requests to book still Requested (the reply promised in 24 hours, 5.3).
 * - Admins only (scope.viewAll): INSURANCE_EXPIRING (live boats, within 30
 *   days or expired, 3.7) and PAYOUT_PROBLEM (an owner payout that failed in
 *   the last 30 days with nothing sent since, 14.5).
 * A broker sees their own trips and inquiries and the unassigned ones.
 */
export async function needsAttention(
  q: Queryable,
  scope: StaffScope,
  now: Date,
  policy: Policy
): Promise<AttentionItem[]> {
  const base = scope.viewAll ? "/admin" : "/brokers";
  const items: AttentionItem[] = [];

  for (const { row, ownerPaySuggestion } of await flaggedTrips(q, scope, now, policy, scope.viewAll)) {
    for (const item of tripAttention(row, base)) {
      const label =
        item.flag === "OWNER_PAY_DECISION" && ownerPaySuggestion
          ? `${item.label} (${ownerPaySuggestion})`
          : item.label;
      items.push({ ...item, label });
    }
  }

  const newInquiries = await q
    .select({ id: inquiries.id, createdAt: inquiries.createdAt, customerName: customers.name })
    .from(inquiries)
    .innerJoin(customers, eq(customers.id, inquiries.customerId))
    .where(
      and(
        eq(inquiries.status, "NEW"),
        isNull(inquiries.firstRepliedAt),
        scope.viewAll
          ? undefined
          : or(eq(inquiries.staffUserId, scope.userId), isNull(inquiries.staffUserId))
      )
    );
  for (const i of newInquiries) {
    const due = replyDueAt(i.createdAt);
    items.push({
      flag: "INQUIRY_REPLY_DUE",
      label: `${due.getTime() <= now.getTime() ? "Reply overdue" : "Reply due"}: ${i.customerName}`,
      href: scope.viewAll ? `/admin/trips/leads/${i.id}` : `/brokers/trips/leads/${i.id}`,
      at: due,
      inquiryId: i.id,
    });
  }

  const requests = await reportTrips(q, {
    stages: ["REQUESTED"],
    scope,
    where: eq(trips.bookedVia, "REQUEST"),
  });
  for (const t of requests) {
    const due = replyDueAt(t.createdAt);
    items.push({
      flag: "INQUIRY_REPLY_DUE",
      label: `${due.getTime() <= now.getTime() ? "Reply overdue" : "Reply due"}: ${t.customerName}'s request, ${formatTripRef(t.number)}`,
      href: `${base}/trips/${t.id}`,
      at: due,
      tripId: t.id,
    });
  }

  if (scope.viewAll) {
    for (const b of await insuranceExpiring(q, now)) {
      items.push({
        flag: "INSURANCE_EXPIRING",
        label: `${b.expiresAt.getTime() <= now.getTime() ? "Insurance expired" : "Insurance expiring"}: ${b.boatName}`,
        href: `/admin/boats/${b.boatId}`,
        at: b.expiresAt,
        boatId: b.boatId,
      });
    }

    for (const p of await failedOwnerPayouts(q, now)) {
      const why = p.failureReason ? ` (${p.failureReason})` : "";
      items.push({
        flag: "PAYOUT_PROBLEM",
        label: `Owner payout failed: ${p.boatName}, ${formatTripRef(p.number)}${why}`,
        href: `/admin/people/owners/${p.ownerAccountId}`,
        at: p.at,
        tripId: p.tripId,
        boatId: p.boatId,
      });
    }
  }

  return items.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * This sail month's boats by what KOS keeps from them, then by trips.
 * Each boat gets what its own lines and costs bring in, plus a share of the
 * trip's fee, discount and shared costs by what its lines charge
 * (kosKeepsByBoat). Trips counts the booked ones; a cancelled trip adds only
 * what KOS kept.
 */
export async function fleetLeaders(
  q: Queryable,
  now: Date,
  limit: number
): Promise<{ boatId: string; boatName: string; trips: number; kosKeepsCents: number }[]> {
  const { trips: sailing } = await sailingThisMonth(q, now, undefined);
  if (sailing.length === 0) return [];
  const boatRows = await q
    .select({ tripBoatId: tripBoats.id, boatId: boats.id, boatName: boats.name })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(
      inArray(
        tripBoats.tripId,
        sailing.map((t) => t.trip.id)
      )
    );
  const boatOf = new Map(boatRows.map((r) => [r.tripBoatId, r]));

  const leaders = new Map<
    string,
    { boatId: string; boatName: string; trips: Set<string>; kosKeeps: Cents[] }
  >();
  for (const { trip, facts } of sailing) {
    const s = sailFigures(facts);
    for (const share of kosKeepsByBoat(facts)) {
      const boat = boatOf.get(share.tripBoatId);
      if (!boat) continue;
      let entry = leaders.get(boat.boatId);
      if (!entry) {
        entry = { boatId: boat.boatId, boatName: boat.boatName, trips: new Set(), kosKeeps: [] };
        leaders.set(boat.boatId, entry);
      }
      entry.kosKeeps.push(share.cents);
      if (s.booked) entry.trips.add(trip.id);
    }
  }
  return [...leaders.values()]
    .map((e) => ({
      boatId: e.boatId,
      boatName: e.boatName,
      trips: e.trips.size,
      kosKeepsCents: sumCents(e.kosKeeps),
    }))
    .sort(
      (a, b) =>
        b.kosKeepsCents - a.kosKeepsCents || b.trips - a.trips || a.boatName.localeCompare(b.boatName)
    )
    .slice(0, Math.max(0, Math.floor(limit)));
}
