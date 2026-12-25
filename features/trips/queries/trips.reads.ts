import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boats,
  customers,
  inquiries,
  legacyQuoteLinks,
  tripBoats,
  tripFigures,
  trips,
  users,
} from "@/database/schema";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import type { StaffScope } from "@/features/inquiries/inquiry.types";
import { figuresAreBehind } from "@/features/money/queries/trip-figures.reads";
import { addDays, localDate, minutesAfterLocalMidnight } from "@/shared/domain/local-time";
import { RULES, type Policy } from "@/shared/domain/policy";
import { parseTripRef } from "@/shared/domain/trip-ref";
import { BOOKED_STAGES, type BookedVia, type TripStage } from "@/shared/domain/values";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { reminderDates, tripMoney } from "@/shared/money";
import type { TripListFilters, TripRow } from "../trip.types";
import { loadTripMoneyFacts } from "./trip-money.reads";
import { firstStartSql, lastEndSql, likePattern, tripTimezoneSql } from "./trip-sql";
import { getBoardRows } from "./trip-views.reads";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export async function getTrip(q: Queryable, id: string): Promise<TripRow | null> {
  if (!isUuid(id)) return null;
  const [row] = await q.select().from(trips).where(eq(trips.id, id)).limit(1);
  return row ?? null;
}

/** The trip an inquiry was converted into, if any (trip.inquiry_id is unique). */
export async function findTripIdByInquiry(q: Queryable, inquiryId: string): Promise<string | null> {
  if (!isUuid(inquiryId)) return null;
  const [row] = await q
    .select({ id: trips.id })
    .from(trips)
    .where(eq(trips.inquiryId, inquiryId))
    .limit(1);
  return row?.id ?? null;
}

/** An old proposal link's token (legacy_quote_link) → the trip's id. */
export async function findTripIdByLegacyToken(q: Queryable, token: string): Promise<string | null> {
  if (!isUuid(token)) return null;
  const [row] = await q
    .select({ tripId: legacyQuoteLinks.tripId })
    .from(legacyQuoteLinks)
    .where(eq(legacyQuoteLinks.token, token))
    .limit(1);
  return row?.tripId ?? null;
}

/**
 * An old admin link's id: a trip, a trip boat (an old booking id) or an
 * inquiry (an old inquiry-class booking id). Trip and trip boat ids carry
 * over from the old booking ids (SCHEMA §8.6, §8.7).
 */
export async function resolveLegacyId(
  q: Queryable,
  id: string
): Promise<{ kind: "trip" | "inquiry"; id: string } | null> {
  if (!isUuid(id)) return null;
  const [trip] = await q.select({ id: trips.id }).from(trips).where(eq(trips.id, id)).limit(1);
  if (trip) return { kind: "trip", id: trip.id };
  const [boat] = await q
    .select({ tripId: tripBoats.tripId })
    .from(tripBoats)
    .where(eq(tripBoats.id, id))
    .limit(1);
  if (boat) return { kind: "trip", id: boat.tripId };
  const [inquiry] = await q
    .select({ id: inquiries.id })
    .from(inquiries)
    .where(eq(inquiries.id, id))
    .limit(1);
  return inquiry ? { kind: "inquiry", id: inquiry.id } : null;
}

/** What the access checks read about a trip. */
export async function getTripAccess(
  q: Queryable,
  id: string
): Promise<{
  id: string;
  stage: TripStage;
  bookedVia: BookedVia;
  staffUserId: string | null;
  hiddenUntilPaid: boolean;
  customerId: string;
  customerUserId: string | null;
  customerEmail: string | null;
} | null> {
  if (!isUuid(id)) return null;
  const [row] = await q
    .select({
      id: trips.id,
      stage: trips.stage,
      bookedVia: trips.bookedVia,
      staffUserId: trips.staffUserId,
      hiddenUntilPaid: trips.hiddenUntilPaid,
      customerId: trips.customerId,
      customerUserId: customers.userId,
      customerEmail: customers.email,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(eq(trips.id, id))
    .limit(1);
  return row ?? null;
}

/** The trip's time zone (tripTimezoneSql), or null when there's no such trip. */
export async function getTripTimezone(q: Queryable, tripId: string): Promise<string | null> {
  const [row] = await q
    .select({ timezone: tripTimezoneSql })
    .from(trips)
    .where(eq(trips.id, tripId))
    .limit(1);
  return row?.timezone ?? null;
}

/** Any user's display name (else their email), or null when there's no such user. */
export async function getUserName(q: Queryable, userId: string): Promise<string | null> {
  if (!isUuid(userId)) return null;
  const [row] = await q
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row ? row.name.trim() || row.email : null;
}

/** An active boat on the trip matches this condition (a correlated EXISTS on trip_boat). */
export function hasActiveBoat(q: Queryable, where: SQL | undefined): SQL {
  return exists(
    q
      .select({ one: sql`1` })
      .from(tripBoats)
      .where(and(eq(tripBoats.tripId, trips.id), isNull(tripBoats.removedAt), where))
  );
}

/**
 * The trips a staff member sees (section 9): a broker only their own, an
 * admin all (no condition). Every trip list and report reads it.
 */
export function tripsInScope(scope: StaffScope): SQL | undefined {
  return scope.viewAll ? undefined : eq(trips.staffUserId, scope.userId);
}

/** The WHERE of a trip list: never a hidden Instant Book trip (risk 16), and only what the scope may see. */
export function listConditions(q: Queryable, f: TripListFilters, scope: StaffScope): SQL[] {
  const conds: SQL[] = [eq(trips.hiddenUntilPaid, false)];
  const inScope = tripsInScope(scope);
  if (inScope) conds.push(inScope);
  if (f.stages && f.stages.length > 0) conds.push(inArray(trips.stage, f.stages));
  if (f.staff === "me") conds.push(eq(trips.staffUserId, scope.userId));
  else if (f.staff === "unassigned") conds.push(isNull(trips.staffUserId));
  else if (f.staff) conds.push(isUuid(f.staff) ? eq(trips.staffUserId, f.staff) : sql`false`);
  if (f.regionId) conds.push(eq(trips.regionId, f.regionId));
  if (f.customerId) {
    conds.push(isUuid(f.customerId) ? eq(trips.customerId, f.customerId) : sql`false`);
  }
  if (f.boatId) {
    conds.push(isUuid(f.boatId) ? hasActiveBoat(q, eq(tripBoats.boatId, f.boatId)) : sql`false`);
  }
  if (f.from || f.to) {
    conds.push(
      hasActiveBoat(
        q,
        and(
          f.to ? lt(tripBoats.startsAt, f.to) : undefined,
          f.from ? gt(tripBoats.endsAt, f.from) : undefined
        )
      )
    );
  }
  const text = f.text?.trim();
  if (text) {
    const pattern = likePattern(text);
    const digits = text.replace(/\D/g, "");
    const number = parseTripRef(text) ?? (/^\d{4,9}$/.test(text) ? Number(text) : null);
    const matches: SQL[] = [
      exists(
        q
          .select({ one: sql`1` })
          .from(customers)
          .where(
            and(
              eq(customers.id, trips.customerId),
              or(
                ilike(customers.name, pattern),
                ilike(customers.email, pattern),
                ilike(customers.relayEmail, pattern),
                digits.length >= 4
                  ? sql`regexp_replace(coalesce(${customers.phone}, ''), '\\D', '', 'g') like ${`%${digits}%`}`
                  : undefined
              )
            )
          )
      ),
      exists(
        q
          .select({ one: sql`1` })
          .from(tripBoats)
          .innerJoin(boats, eq(boats.id, tripBoats.boatId))
          .where(and(eq(tripBoats.tripId, trips.id), ilike(boats.name, pattern)))
      ),
    ];
    if (number !== null && number <= 2_147_483_647) matches.push(eq(trips.number, number));
    conds.push(or(...matches)!);
  }
  return conds;
}

/**
 * The trip ids for a list, in its sort, one page of them. Always
 * hidden_until_paid = false. A broker's scope is their own trips.
 *
 * Filtering by an attention flag works the flags out in TypeScript for every
 * candidate, then pages (risk 17: fine at KOS volume). It reads the policy and
 * the clock itself, since the flags depend on both.
 */
export async function listTripIds(
  q: Queryable,
  f: TripListFilters,
  scope: StaffScope
): Promise<{ ids: string[]; total: number }> {
  const where = and(...listConditions(q, f, scope));
  const order =
    f.sort === "created"
      ? [desc(trips.createdAt), desc(trips.id)]
      : f.sort === "updated"
        ? [desc(trips.updatedAt), desc(trips.id)]
        : [sql`${firstStartSql} asc nulls last`, desc(trips.createdAt), desc(trips.id)];
  const pageSize = Math.max(1, Math.min(200, Math.floor(f.pageSize)));
  const page = Math.max(1, Math.floor(f.page));

  if (f.attention) {
    const all = await q
      .select({ id: trips.id })
      .from(trips)
      .where(where)
      .orderBy(...order);
    const policy = await getPolicy(q);
    const rows = await getBoardRows(
      q,
      all.map((r) => r.id),
      new Date(),
      policy
    );
    const flagged = rows.filter((r) => r.attention.includes(f.attention!)).map((r) => r.tripId);
    return { ids: flagged.slice((page - 1) * pageSize, page * pageSize), total: flagged.length };
  }

  const [count] = await q
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(trips)
    .where(where);
  const rows = await q
    .select({ id: trips.id })
    .from(trips)
    .where(where)
    .orderBy(...order)
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { ids: rows.map((r) => r.id), total: count?.n ?? 0 };
}

type WorkKind =
  | "complete"
  | "lose"
  | "confirm"
  | "not_confirmed"
  | "trip_details"
  | "thank_you"
  | "balance"
  | "requests_awaiting_reply";

/**
 * The visible trips in these stages, with their zone and first and last active times. In id
 * order: the batch jobs lock them as they come, and two batches must take them the same way.
 * trip_figures is joined only for `extra` to narrow by; the job decides on the facts (R1).
 */
async function candidates(q: Queryable, stages: readonly TripStage[], extra?: SQL) {
  return q
    .select({
      id: trips.id,
      timezone: tripTimezoneSql,
      firstStart: firstStartSql,
      lastEnd: lastEndSql,
    })
    .from(trips)
    .leftJoin(tripFigures, eq(tripFigures.tripId, trips.id))
    .where(and(inArray(trips.stage, stages), eq(trips.hiddenUntilPaid, false), extra))
    .orderBy(asc(trips.id));
}

const localMinutes = (now: Date, timezone: string) => minutesAfterLocalMidnight(now, timezone);

/**
 * The trips a job has work on, with the key its message or alert dedupes on.
 * Hidden Instant Book trips are never included (the checkout sweeper handles
 * them). Each kind has a lookback window, so a first run never works through
 * history:
 * - complete: Reserved or Confirmed, every boat still on it has ended (6.5). Key `complete:<tripId>`.
 * - lose: Requested or Quoted whose first start has passed (6.6). Key `lose:<tripId>`.
 *   The job decides lost or flagged from the money.
 * - confirm: Reserved and not started, every boat with the owner's OK and a captain (6.3): what
 *   held it back may be sorted out on another trip. Key `confirm:<tripId>`.
 * - not_confirmed: Reserved, starting within notConfirmedAlertHours (6.3).
 *   Key `team:not_confirmed:<tripId>:<first start ISO>`.
 * - trip_details: each boat of a Reserved or Confirmed trip starting within
 *   48 hours, from 9:00 region-local. Key `trip_details:<tripBoatId>:<startsAt ISO>`.
 * - thank_you: Completed (not no-shows), ended 1–3 days ago, from 10:00 local. Key `thank_you:<tripId>`.
 * - balance: booked trips owing more than is still clearing, not on pay later, from 9:00 local:
 *   `balance_reminder:<tripId>:<dueDate>` from the reminder day until the due
 *   date, `balance_due:<tripId>:<dueDate>` on the due date, and
 *   `team:overdue:<tripId>:<dueDate>` from the day after it for 3 days (8.1).
 * - requests_awaiting_reply: Requested REQUEST trips created 20–48 hours ago
 *   (5.3). Key `team:reply_due:<tripId>`.
 */
export async function tripsNeedingWork(
  q: Queryable,
  kind: WorkKind,
  now: Date,
  policy: Policy
): Promise<{ tripId: string; tripBoatId?: string; dueKey: string }[]> {
  const at = now.getTime();
  switch (kind) {
    case "complete": {
      const rows = await candidates(q, ["RESERVED", "CONFIRMED"]);
      return rows
        .filter((r) => r.lastEnd !== null && r.lastEnd.getTime() <= at)
        .map((r) => ({ tripId: r.id, dueKey: `complete:${r.id}` }));
    }
    case "lose": {
      const rows = await candidates(q, ["REQUESTED", "QUOTED"]);
      return rows
        .filter((r) => r.firstStart !== null && r.firstStart.getTime() <= at)
        .map((r) => ({ tripId: r.id, dueKey: `lose:${r.id}` }));
    }
    case "confirm": {
      const rows = await candidates(
        q,
        ["RESERVED"],
        sql`not exists (
          select 1 from trip_boat waiting
           where waiting.trip_id = "trip"."id" and waiting.removed_at is null
             and (waiting.owner_confirmed_at is null or waiting.captain_user_id is null))`
      );
      return rows
        .filter((r) => r.firstStart !== null && r.firstStart.getTime() > at)
        .map((r) => ({ tripId: r.id, dueKey: `confirm:${r.id}` }));
    }
    case "not_confirmed": {
      const rows = await candidates(q, ["RESERVED"]);
      const until = at + policy.notConfirmedAlertHours * HOUR_MS;
      return rows
        .filter(
          (r) =>
            r.firstStart !== null && r.firstStart.getTime() > at && r.firstStart.getTime() <= until
        )
        .map((r) => ({
          tripId: r.id,
          dueKey: `team:not_confirmed:${r.id}:${r.firstStart!.toISOString()}`,
        }));
    }
    case "trip_details": {
      const until = new Date(at + RULES.tripDetailsHoursBefore * HOUR_MS);
      const rows = await q
        .select({
          tripId: trips.id,
          tripBoatId: tripBoats.id,
          startsAt: tripBoats.startsAt,
          timezone: tripTimezoneSql,
        })
        .from(tripBoats)
        .innerJoin(trips, eq(trips.id, tripBoats.tripId))
        .where(
          and(
            inArray(trips.stage, ["RESERVED", "CONFIRMED"]),
            eq(trips.hiddenUntilPaid, false),
            isNull(tripBoats.removedAt),
            gt(tripBoats.startsAt, now),
            lte(tripBoats.startsAt, until)
          )
        )
        .orderBy(asc(tripBoats.startsAt));
      return rows
        .filter((r) => localMinutes(now, r.timezone) >= RULES.reminderLocalHour * 60)
        .map((r) => ({
          tripId: r.tripId,
          tripBoatId: r.tripBoatId,
          dueKey: `trip_details:${r.tripBoatId}:${r.startsAt.toISOString()}`,
        }));
    }
    case "thank_you": {
      const rows = await candidates(q, ["COMPLETED"], eq(trips.noShow, false));
      return rows
        .filter(
          (r) =>
            r.lastEnd !== null &&
            r.lastEnd.getTime() <= at - DAY_MS &&
            r.lastEnd.getTime() >= at - 3 * DAY_MS &&
            localMinutes(now, r.timezone) >= RULES.thankYouLocalHour * 60
        )
        .map((r) => ({ tripId: r.id, dueKey: `thank_you:${r.id}` }));
    }
    case "balance": {
      // A stored balance only narrows the trips to load; a trip whose row is behind is loaded too.
      const rows = await candidates(
        q,
        BOOKED_STAGES,
        and(isNull(trips.payLaterSetAt), or(gt(tripFigures.balanceCents, 0), figuresAreBehind))
      );
      const facts = await loadTripMoneyFacts(
        q,
        rows.map((r) => r.id)
      );
      const out: { tripId: string; dueKey: string }[] = [];
      for (const r of rows) {
        const f = facts.get(r.id);
        if (!f || localMinutes(now, r.timezone) < RULES.reminderLocalHour * 60) continue;
        const today = localDate(now, r.timezone);
        const money = tripMoney(f, today);
        // A balance that money still clearing covers isn't owed (balanceNotice agrees).
        if (money.balanceCents <= money.clearingCents || money.dueDate === null) continue;
        const { reminder, due } = reminderDates(money.dueDate, policy.balanceReminderDays);
        if (today >= reminder && today < due) {
          out.push({ tripId: r.id, dueKey: `balance_reminder:${r.id}:${due}` });
        } else if (today === due) {
          out.push({ tripId: r.id, dueKey: `balance_due:${r.id}:${due}` });
        } else if (today > due && today <= addDays(due, 3)) {
          out.push({ tripId: r.id, dueKey: `team:overdue:${r.id}:${due}` });
        }
      }
      return out;
    }
    case "requests_awaiting_reply": {
      const from = new Date(at - RULES.alertLookbackHours * HOUR_MS);
      const to = new Date(at - RULES.inquiryAlertHours * HOUR_MS);
      const rows = await q
        .select({ id: trips.id })
        .from(trips)
        .where(
          and(
            eq(trips.stage, "REQUESTED"),
            eq(trips.bookedVia, "REQUEST"),
            eq(trips.hiddenUntilPaid, false),
            gte(trips.createdAt, from),
            lte(trips.createdAt, to)
          )
        )
        .orderBy(asc(trips.createdAt));
      return rows.map((r) => ({ tripId: r.id, dueKey: `team:reply_due:${r.id}` }));
    }
  }
}
