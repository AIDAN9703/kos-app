import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, tripBoats, trips } from "@/database/schema";
import type { StaffScope } from "@/features/inquiries/inquiry.types";
import {
  sailTotals,
  type SailScope,
  type SailTotals,
} from "@/features/money/queries/finance.reads";
import type { BoardRow } from "@/features/trips/board.types";
import { loadTripMoneyFacts, payoutHoldFactsFrom } from "@/features/trips/queries/trip-money.reads";
import { boatTimezoneSql } from "@/features/trips/queries/trip-sql";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import { tripsInScope } from "@/features/trips/queries/trips.reads";
import type { LocalDate } from "@/shared/domain/local-time";
import { RULES, type Policy } from "@/shared/domain/policy";
import { OPEN_STAGES } from "@/shared/domain/values";
import { payoutHold, type Cents } from "@/shared/money";
import { aheadPeriod } from "../domain/dashboard";
import { cancellationSuggestions, suggestedPayWords } from "../domain/report-figures";

/**
 * Reads for the dashboard and Needs you (rules 6.8 and 15): the trips still
 * to sail in a period, the board's flagged trips, and boats whose insurance
 * runs out. Money figures add up trip_figures (finance.reads.ts), so the
 * dashboard and Money's statement agree. Hidden Instant Book trips (still in
 * checkout) are in no list or figure.
 */

const DAY_MS = 86_400_000;

const daysFrom = (at: Date, days: number) => new Date(at.getTime() + days * DAY_MS);

/**
 * The suggested owner pay on each cancelled trip whose Needs you line asks
 * for an owner pay decision (risk 15), with the boats' names. Admins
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

/** Trips that can carry a board flag, at any age (see flaggedTrips). */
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
    .where(and(eq(trips.hiddenUntilPaid, false), tripsInScope(scope), flaggable));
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

/** Live boats whose insurance runs out within 30 days, or has (3.7), each with its zone, where its last day is. */
export async function insuranceExpiring(
  q: Queryable,
  now: Date
): Promise<{ boatId: string; boatName: string; expiresAt: Date; timezone: string }[]> {
  const rows = await q
    .select({
      id: boats.id,
      name: boats.name,
      expiry: boats.insuranceExpiry,
      timezone: boatTimezoneSql,
    })
    .from(boats)
    .where(
      and(
        eq(boats.active, true),
        isNotNull(boats.insuranceExpiry),
        lt(boats.insuranceExpiry, daysFrom(now, RULES.insuranceReminderDays))
      )
    );
  return rows.map((b) => ({
    boatId: b.id,
    boatName: b.name,
    expiresAt: b.expiry as Date,
    timezone: b.timezone,
  }));
}

/**
 * The scope's trips still to sail, from the team's `today` on (aheadPeriod), added up; null once
 * the scope is over. Beside sailTotals over the scope it splits the guests' balance (paymentsSplit).
 */
export async function aheadTotals(
  q: Queryable,
  scope: SailScope,
  today: LocalDate
): Promise<SailTotals | null> {
  const ahead = aheadPeriod(scope, today);
  return ahead ? sailTotals(q, { ...ahead, regionId: scope.regionId }) : null;
}
