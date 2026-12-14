import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  lte,
  notInArray,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Queryable } from "@/database/client";
import {
  boats,
  events,
  ownerAccountMembers,
  ownerAccounts,
  ownerPayouts,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import { loadPayoutHoldFacts, loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { normalizeEmail } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { isPlaceholderEmail } from "@/shared/lib/utils/people-display";
import { MONEY_STAGES, type PayoutMethod } from "@/shared/domain/values";
import { AccessDenied } from "@/shared/lib/errors";
import {
  cancellationOwnerShareCents,
  keptCents,
  payoutHold,
  payoutPosition,
  payoutReleasable,
  totalBeforeCreditsCents,
  type PayoutFact,
  type PayoutHold,
} from "@/shared/money";
import { bankApproval, payoutSetupFrom, zelleApproval } from "../domain/payout-approval";
import { standingRelease } from "../domain/release";
import type { OwnerPayoutSetup, PayoutLine, PayoutRecord } from "../payout.types";

/**
 * Owner payouts, read. A trip boat's owner pay is `trip_boat.owner_pay_cents`;
 * what went out is its `owner_payout` rows; where it stands is
 * `payoutPosition` and why it waits is `payoutHold` (shared/money). Nothing
 * here is access-checked: doors and flows decide who may see it.
 */

/** A row's money less what was pulled back (a new SQL each time: mapWith changes the one it's on). */
const netOf = () =>
  sql<number>`(${ownerPayouts.amountCents} - ${ownerPayouts.reversedCents})`.mapWith(Number);

/** The trip boat has payout rows that moved or are moving money. */
const hasLiveRows = sql`exists (select 1 from ${ownerPayouts} p
  where p.trip_boat_id = ${tripBoats.id} and p.status in ('PENDING', 'HELD', 'PAID'))`;

/**
 * Owner pay still in play: owed on a booked or cancelled trip, or money moved
 * for it. A quote's owner pay (set from the rates at pricing) isn't owed yet.
 */
const inPlay = sql`(
  (${inArray(trips.stage, MONEY_STAGES)} and ${tripBoats.ownerPayCents} is not null)
  or ${hasLiveRows})`;

/**
 * Not settled: what was paid differs from what's owed, or money is held or in
 * flight for the current owner.
 */
const unsettled = sql`(
  coalesce(${tripBoats.ownerPayCents}, 0) <> coalesce((select sum(p.amount_cents - p.reversed_cents)
    from ${ownerPayouts} p where p.trip_boat_id = ${tripBoats.id} and p.status = 'PAID'), 0)
  or exists (select 1 from ${ownerPayouts} p where p.trip_boat_id = ${tripBoats.id}
    and p.owner_account_id = ${tripBoats.ownerAccountId} and p.status in ('PENDING', 'HELD')))`;

// ── Owner accounts ───────────────────────────────────────────────────────────

/** The owner account's payout columns and what the payout code needs to know about it. */
export interface PayoutAccount {
  id: string;
  name: string;
  kind: "INDIVIDUAL" | "BUSINESS";
  isHouse: boolean;
  contactEmail: string | null;
  payoutMethod: "STRIPE" | "ZELLE" | null;
  zelleContact: string | null;
  stripeAccountId: string | null;
  stripePayoutsEnabled: boolean;
  stripeBankLast4: string | null;
  directDepositSince: Date | null;
  approvedZelleContact: string | null;
  approvedStripeAccountId: string | null;
  approvedBankLast4: string | null;
  payoutApprovedAt: Date | null;
}

const accountColumns = {
  id: ownerAccounts.id,
  name: ownerAccounts.name,
  kind: ownerAccounts.kind,
  isHouse: ownerAccounts.isHouse,
  contactEmail: ownerAccounts.contactEmail,
  payoutMethod: ownerAccounts.payoutMethod,
  zelleContact: ownerAccounts.zelleContact,
  stripeAccountId: ownerAccounts.stripeAccountId,
  stripePayoutsEnabled: ownerAccounts.stripePayoutsEnabled,
  stripeBankLast4: ownerAccounts.stripeBankLast4,
  directDepositSince: ownerAccounts.directDepositSince,
  approvedZelleContact: ownerAccounts.approvedZelleContact,
  approvedStripeAccountId: ownerAccounts.approvedStripeAccountId,
  approvedBankLast4: ownerAccounts.approvedBankLast4,
  payoutApprovedAt: ownerAccounts.payoutApprovedAt,
};

export async function getPayoutAccount(q: Queryable, id: string): Promise<PayoutAccount | null> {
  const [row] = await q.select(accountColumns).from(ownerAccounts).where(eq(ownerAccounts.id, id));
  return row ?? null;
}

export async function findOwnerByStripeAccount(
  q: Queryable,
  stripeAccountId: string
): Promise<PayoutAccount | null> {
  const [row] = await q
    .select(accountColumns)
    .from(ownerAccounts)
    .where(eq(ownerAccounts.stripeAccountId, stripeAccountId));
  return row ?? null;
}

/** Can receive direct deposit: Stripe says it's ready, and it isn't the house account. */
export function canReceive(o: {
  stripeAccountId: string | null;
  stripePayoutsEnabled: boolean;
  isHouse: boolean;
}): boolean {
  return Boolean(o.stripeAccountId) && o.stripePayoutsEnabled && !o.isHouse;
}

/** The owner's payout setup. AccessDenied 404 when there's no such owner. */
export async function getPayoutSetup(
  q: Queryable,
  ownerAccountId: string
): Promise<OwnerPayoutSetup> {
  const account = await getPayoutAccount(q, ownerAccountId);
  if (!account) throw new AccessDenied("Owner not found", 404);
  return payoutSetupFrom(account);
}

/**
 * Owners with a Zelle or a ready bank a super admin hasn't approved as it
 * stands (payout-approval.ts says the same in code), with when the account
 * last changed. KOS fleet is never paid out.
 */
export async function accountsAwaitingApproval(
  q: Queryable
): Promise<(PayoutAccount & { updatedAt: Date })[]> {
  return q
    .select({ ...accountColumns, updatedAt: ownerAccounts.updatedAt })
    .from(ownerAccounts)
    .where(
      and(
        eq(ownerAccounts.isHouse, false),
        sql`(
          (${ownerAccounts.zelleContact} is not null and (${ownerAccounts.payoutApprovedAt} is null
            or ${ownerAccounts.approvedZelleContact} is distinct from ${ownerAccounts.zelleContact}))
          or (${ownerAccounts.stripeAccountId} is not null and ${ownerAccounts.stripePayoutsEnabled}
            and (${ownerAccounts.payoutApprovedAt} is null
              or ${ownerAccounts.approvedStripeAccountId} is distinct from ${ownerAccounts.stripeAccountId}
              or ${ownerAccounts.approvedBankLast4} is distinct from ${ownerAccounts.stripeBankLast4})))`
      )
    )
    .orderBy(asc(ownerAccounts.name));
}

/** Owners that can receive direct deposit (method chosen or not: held money still goes out). */
export async function stripeReadyOwners(q: Queryable): Promise<PayoutAccount[]> {
  return q
    .select(accountColumns)
    .from(ownerAccounts)
    .where(
      and(
        eq(ownerAccounts.stripePayoutsEnabled, true),
        isNotNull(ownerAccounts.stripeAccountId),
        eq(ownerAccounts.isHouse, false)
      )
    );
}

/**
 * Who hears that money went out: the account's Owners (Managers see no money),
 * else its contact email. Addresses are normalized and each comes once, since
 * message dedupe keys are built from them. The name is for the greeting: the
 * first name, else the first word of the full name.
 */
export async function ownerPayRecipients(
  q: Queryable,
  ownerAccountId: string
): Promise<{ email: string; name: string | null }[]> {
  const members = await q
    .select({ email: users.email, firstName: users.firstName, fullName: users.name })
    .from(ownerAccountMembers)
    .innerJoin(users, eq(users.id, ownerAccountMembers.userId))
    .where(
      and(
        eq(ownerAccountMembers.ownerAccountId, ownerAccountId),
        eq(ownerAccountMembers.role, "OWNER")
      )
    )
    .orderBy(asc(users.email));
  const owners = new Map<string, string | null>();
  for (const m of members) {
    const email = normalizeEmail(m.email);
    // A stand-in login address (…@kos.placeholder) reaches nobody.
    if (email === null || isPlaceholderEmail(email) || owners.has(email)) continue;
    owners.set(email, m.firstName?.trim() || m.fullName.trim().split(/\s+/)[0] || null);
  }
  if (owners.size > 0) return [...owners].map(([email, name]) => ({ email, name }));
  const [account] = await q
    .select({ email: ownerAccounts.contactEmail })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, ownerAccountId));
  const contact = normalizeEmail(account?.email);
  return contact ? [{ email: contact, name: null }] : [];
}

// ── Payout lines ────────────────────────────────────────────────────────────

/** What a trip boat's description in Stripe, an email or an alert says about it. */
export interface TripBoatLabel {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  boatName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
}

export async function tripBoatLabels(
  q: Queryable,
  tripBoatIds: string[]
): Promise<Map<string, TripBoatLabel>> {
  if (tripBoatIds.length === 0) return new Map();
  const rows = await q
    .select({
      tripBoatId: tripBoats.id,
      tripId: tripBoats.tripId,
      number: trips.number,
      boatName: boats.name,
      boatTitle: boats.displayTitle,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      timezone: tripTimezoneSql,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(inArray(tripBoats.id, tripBoatIds));
  return new Map(
    rows.map((r) => [
      r.tripBoatId,
      {
        tripBoatId: r.tripBoatId,
        tripId: r.tripId,
        tripRef: formatTripRef(r.number),
        boatName: r.boatTitle || r.boatName,
        startsAt: r.startsAt,
        endsAt: r.endsAt,
        timezone: r.timezone,
      },
    ])
  );
}

const factColumns = {
  id: ownerPayouts.id,
  tripBoatId: ownerPayouts.tripBoatId,
  ownerAccountId: ownerPayouts.ownerAccountId,
  amountCents: ownerPayouts.amountCents,
  reversedCents: ownerPayouts.reversedCents,
  method: ownerPayouts.method,
  status: ownerPayouts.status,
  paymentId: ownerPayouts.paymentId,
};

async function factsByTripBoat(
  q: Queryable,
  tripBoatIds: string[]
): Promise<Map<string, PayoutFact[]>> {
  const byTripBoat = new Map<string, PayoutFact[]>();
  if (tripBoatIds.length === 0) return byTripBoat;
  const rows = await q
    .select(factColumns)
    .from(ownerPayouts)
    .where(inArray(ownerPayouts.tripBoatId, tripBoatIds))
    .orderBy(asc(ownerPayouts.createdAt), asc(ownerPayouts.id));
  for (const { tripBoatId, ...fact } of rows) {
    const list = byTripBoat.get(tripBoatId) ?? [];
    list.push(fact);
    byTripBoat.set(tripBoatId, list);
  }
  return byTripBoat;
}

/** Every payout row of one trip boat, any owner, oldest first. */
export async function payoutFactsForTripBoat(
  q: Queryable,
  tripBoatId: string
): Promise<PayoutFact[]> {
  return (await factsByTripBoat(q, [tripBoatId])).get(tripBoatId) ?? [];
}

/**
 * Owner pay suggested once the trip is cancelled: the owner's share of what
 * KOS kept (rule 9.3). A dropped boat's lines are gone, so there's nothing to
 * take its share of, and staff decide it by hand (null).
 */
function suggestionFor(
  hold: PayoutHold | null,
  ownerPayCents: number | null,
  money: { totalBeforeCreditsCents: number; keptCents: number } | undefined
): number | null {
  if (hold !== "CANCELLED_AWAITING_DECISION" || ownerPayCents === null || !money) return null;
  return cancellationOwnerShareCents({
    ownerPayCents,
    totalBeforeCreditsCents: money.totalBeforeCreditsCents,
    keptCents: Math.max(0, money.keptCents),
  });
}

/** The daily run pays it itself: direct deposit, and the trip ended after it was set up. */
function autoPaidFor(r: {
  payoutMethod: "STRIPE" | "ZELLE" | null;
  stripeAccountId: string | null;
  stripePayoutsEnabled: boolean;
  isHouse: boolean;
  directDepositSince: Date | null;
  endsAt: Date;
}): boolean {
  return (
    r.payoutMethod === "STRIPE" &&
    canReceive(r) &&
    r.directDepositSince !== null &&
    r.endsAt.getTime() >= r.directDepositSince.getTime()
  );
}

async function loadLines(q: Queryable, where: SQL | undefined, now: Date): Promise<PayoutLine[]> {
  const rows = await q
    .select({
      tripBoatId: tripBoats.id,
      tripId: tripBoats.tripId,
      number: trips.number,
      stage: trips.stage,
      ownerAccountId: tripBoats.ownerAccountId,
      boatName: boats.name,
      boatTitle: boats.displayTitle,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      timezone: tripTimezoneSql,
      ownerPayCents: tripBoats.ownerPayCents,
      ownerPaySetAt: tripBoats.ownerPaySetAt,
      ownerPayReleasedAt: tripBoats.ownerPayReleasedAt,
      isHouse: ownerAccounts.isHouse,
      payoutMethod: ownerAccounts.payoutMethod,
      zelleContact: ownerAccounts.zelleContact,
      stripeAccountId: ownerAccounts.stripeAccountId,
      stripePayoutsEnabled: ownerAccounts.stripePayoutsEnabled,
      stripeBankLast4: ownerAccounts.stripeBankLast4,
      directDepositSince: ownerAccounts.directDepositSince,
      approvedZelleContact: ownerAccounts.approvedZelleContact,
      approvedStripeAccountId: ownerAccounts.approvedStripeAccountId,
      approvedBankLast4: ownerAccounts.approvedBankLast4,
      payoutApprovedAt: ownerAccounts.payoutApprovedAt,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .where(where)
    .orderBy(asc(tripBoats.startsAt), asc(tripBoats.id));
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.tripBoatId);
  const facts = await factsByTripBoat(q, ids);
  const holdFacts = await loadPayoutHoldFacts(q, ids);
  const holds = new Map<string, PayoutHold | null>();
  for (const r of rows) {
    const f = holdFacts.get(r.tripBoatId);
    if (!f) {
      // A loader gap is a bug; until it's fixed, nothing moves for this boat.
      console.error(`[Payouts] No payout hold facts for trip boat ${r.tripBoatId}`);
    }
    holds.set(r.tripBoatId, f ? payoutHold(f) : "NOT_BOOKED");
  }

  // Only a cancelled trip awaiting the owner pay decision needs its money for the suggestion.
  const cancelledTrips = [
    ...new Set(
      rows
        .filter((r) => holds.get(r.tripBoatId) === "CANCELLED_AWAITING_DECISION")
        .map((r) => r.tripId)
    ),
  ];
  const money = new Map<string, { totalBeforeCreditsCents: number; keptCents: number }>();
  if (cancelledTrips.length > 0) {
    for (const [tripId, f] of await loadTripMoneyFacts(q, cancelledTrips)) {
      money.set(tripId, {
        totalBeforeCreditsCents: totalBeforeCreditsCents(f.lines),
        keptCents: keptCents(f),
      });
    }
  }

  return rows.map((r) => {
    const hold = holds.get(r.tripBoatId) ?? null;
    const autoPaid = autoPaidFor(r);
    const bankApproved = bankApproval(r) === "APPROVED";
    return {
      tripBoatId: r.tripBoatId,
      tripId: r.tripId,
      tripRef: formatTripRef(r.number),
      ownerAccountId: r.ownerAccountId,
      boatName: r.boatTitle || r.boatName,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      timezone: r.timezone,
      stage: r.stage,
      position: payoutPosition({
        ownerPayCents: r.ownerPayCents,
        currentOwnerAccountId: r.ownerAccountId,
        rows: facts.get(r.tripBoatId) ?? [],
      }),
      hold,
      payable: hold === null && payoutReleasable({ boatEndsAt: r.endsAt, now }),
      autoPaid,
      releasedAt: standingRelease(r),
      payeeApproved: autoPaid ? bankApproved : zelleApproval(r) === "APPROVED",
      bankApproved,
      isHouse: r.isHouse,
      suggestedAfterCancelCents: suggestionFor(hold, r.ownerPayCents, money.get(r.tripId)),
    };
  });
}

/**
 * One line per trip boat: what its current owner is owed, paid, held and
 * waiting for, and what holds it. With `tripBoatIds`, exactly those trip boats.
 * Otherwise every trip boat whose owner pay is in play (owed on a booked or
 * cancelled trip, or money moved for it), for these owners or for all.
 */
export async function payoutLines(
  q: Queryable,
  f: { ownerAccountIds?: string[]; tripBoatIds?: string[] },
  now: Date
): Promise<PayoutLine[]> {
  if (f.tripBoatIds?.length === 0 || f.ownerAccountIds?.length === 0) return [];
  return loadLines(
    q,
    and(
      f.tripBoatIds ? inArray(tripBoats.id, f.tripBoatIds) : inPlay,
      f.ownerAccountIds ? inArray(tripBoats.ownerAccountId, f.ownerAccountIds) : undefined
    ),
    now
  );
}

/** Lines still to settle (paid ≠ owed, or money held or in flight) whose trip ended by `endedBy`. */
export async function unsettledLines(
  q: Queryable,
  f: { ownerAccountIds?: string[]; endedBy?: Date },
  now: Date
): Promise<PayoutLine[]> {
  if (f.ownerAccountIds?.length === 0) return [];
  return loadLines(
    q,
    and(
      inPlay,
      unsettled,
      f.ownerAccountIds ? inArray(tripBoats.ownerAccountId, f.ownerAccountIds) : undefined,
      f.endedBy ? lte(tripBoats.endsAt, f.endedBy) : undefined
    ),
    now
  );
}

/** What the owner hasn't received in their bank yet, on a line that's payable now. */
export function owedNowCents(line: PayoutLine): number {
  return line.payable ? Math.max(0, line.position.unpaidCents) : 0;
}

/**
 * Per owner account, what isn't paid yet on lines nothing holds: owed now
 * (the trip is over) and for trips still to sail. An owner with neither isn't
 * in the map.
 */
export async function ownerBalances(
  q: Queryable,
  now: Date
): Promise<Map<string, { owedNowCents: number; toSailCents: number }>> {
  const balances = new Map<string, { owedNowCents: number; toSailCents: number }>();
  for (const line of await unsettledLines(q, {}, now)) {
    const unpaid = line.hold === null ? Math.max(0, line.position.unpaidCents) : 0;
    if (unpaid === 0) continue;
    const had = balances.get(line.ownerAccountId) ?? { owedNowCents: 0, toSailCents: 0 };
    balances.set(
      line.ownerAccountId,
      line.payable
        ? { ...had, owedNowCents: had.owedNowCents + unpaid }
        : { ...had, toSailCents: had.toSailCents + unpaid }
    );
  }
  return balances;
}

// ── Problems ────────────────────────────────────────────────────────────────

/** A failed owner payout stays a problem this long, unless a later one went through (rule 14.5). */
const PAYOUT_PROBLEM_DAYS = 30;

/** An owner payout that failed, with nothing sent, held or paid for its trip boat since. */
export interface FailedPayoutRow {
  payoutId: string;
  ownerAccountId: string;
  ownerName: string;
  tripBoatId: string;
  tripId: string;
  number: number;
  boatId: string;
  /** The boat's name, and its listing title when it has one. */
  boatName: string;
  boatTitle: string | null;
  startsAt: Date;
  timezone: string;
  method: PayoutMethod;
  amountCents: number;
  failureReason: string | null;
  /** When it was sent (the row was made). */
  sentAt: Date;
  /** When it failed (the row last changed). */
  at: Date;
}

/**
 * Owner payouts that failed in the last PAYOUT_PROBLEM_DAYS days with
 * nothing sent, held or paid for that trip boat since. The one read behind
 * Money's Problems and Needs you's PAYOUT_FAILED.
 */
export async function failedOwnerPayouts(q: Queryable, now: Date): Promise<FailedPayoutRow[]> {
  return q
    .select({
      payoutId: ownerPayouts.id,
      ownerAccountId: ownerPayouts.ownerAccountId,
      ownerName: ownerAccounts.name,
      tripBoatId: ownerPayouts.tripBoatId,
      tripId: trips.id,
      number: trips.number,
      boatId: boats.id,
      boatName: boats.name,
      boatTitle: boats.displayTitle,
      startsAt: tripBoats.startsAt,
      timezone: tripTimezoneSql,
      method: ownerPayouts.method,
      amountCents: ownerPayouts.amountCents,
      failureReason: ownerPayouts.failureReason,
      sentAt: ownerPayouts.createdAt,
      at: ownerPayouts.updatedAt,
    })
    .from(ownerPayouts)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerPayouts.ownerAccountId))
    .innerJoin(tripBoats, eq(tripBoats.id, ownerPayouts.tripBoatId))
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(
      and(
        eq(ownerPayouts.status, "FAILED"),
        eq(trips.hiddenUntilPaid, false),
        gte(ownerPayouts.updatedAt, new Date(now.getTime() - PAYOUT_PROBLEM_DAYS * 86_400_000)),
        sql`not exists (select 1 from owner_payout later
                        where later.trip_boat_id = ${ownerPayouts.tripBoatId}
                          and later.created_at > ${ownerPayouts.createdAt}
                          and later.status in ('PENDING', 'HELD', 'PAID'))`
      )
    );
}

// ── History ─────────────────────────────────────────────────────────────────

const voidRows = alias(ownerPayouts, "void_row");

/** An owner's payout rows, newest first. Rows recorded together (migration 0083's history) go by when they were paid. */
export async function listPayoutHistory(
  q: Queryable,
  ownerAccountId: string,
  limit: number
): Promise<PayoutRecord[]> {
  return q
    .select({
      id: ownerPayouts.id,
      tripBoatId: ownerPayouts.tripBoatId,
      amountCents: ownerPayouts.amountCents,
      reversedCents: ownerPayouts.reversedCents,
      method: ownerPayouts.method,
      status: ownerPayouts.status,
      reference: ownerPayouts.reference,
      paidAt: ownerPayouts.paidAt,
      voidsPayoutId: ownerPayouts.voidsPayoutId,
      voidedBy: voidRows.id,
      createdAt: ownerPayouts.createdAt,
    })
    .from(ownerPayouts)
    .leftJoin(voidRows, eq(voidRows.voidsPayoutId, ownerPayouts.id))
    .where(eq(ownerPayouts.ownerAccountId, ownerAccountId))
    .orderBy(desc(ownerPayouts.createdAt), desc(ownerPayouts.paidAt), desc(ownerPayouts.id))
    .limit(limit);
}

// ── Rows the engine works on ────────────────────────────────────────────────

type PayoutRow = typeof ownerPayouts.$inferSelect;

export async function getPayoutRow(q: Queryable, id: string): Promise<PayoutRow | null> {
  const [row] = await q.select().from(ownerPayouts).where(eq(ownerPayouts.id, id));
  return row ?? null;
}

/**
 * Stripe's highest total already logged as pulled back on this row after it
 * was released (PAYOUT_REVERSED events with `unrecorded`), so the same
 * reversal is never logged twice. 0 when there's none.
 */
export async function unrecordedReversalTotal(q: Queryable, payoutId: string): Promise<number> {
  const [row] = await q
    .select({
      cents: sql<number>`coalesce(max((${events.data}->>'reversedTotalCents')::bigint), 0)`.mapWith(
        Number
      ),
    })
    .from(events)
    .where(
      and(
        eq(events.type, EVENT_TYPES.PAYOUT_REVERSED),
        sql`${events.data}->>'payoutId' = ${payoutId}`,
        sql`${events.data}->>'unrecorded' = 'true'`
      )
    );
  return row?.cents ?? 0;
}

/**
 * A Zelle or outside-the-app payout the same person recorded for this trip
 * boat since `since`, with the same amount, method, paid date and reference,
 * and not voided: the same request sent twice (a double click, a retried
 * action).
 */
export async function findRepeatedRecordedPayout(
  q: Queryable,
  r: {
    tripBoatId: string;
    amountCents: number;
    method: "ZELLE" | "OUTSIDE_APP";
    paidAt: Date;
    reference: string | null;
    userId: string;
    since: Date;
  }
): Promise<{ id: string } | null> {
  const [row] = await q
    .select({ id: ownerPayouts.id })
    .from(ownerPayouts)
    .where(
      and(
        eq(ownerPayouts.tripBoatId, r.tripBoatId),
        eq(ownerPayouts.amountCents, r.amountCents),
        eq(ownerPayouts.method, r.method),
        eq(ownerPayouts.status, "PAID"),
        eq(ownerPayouts.paidAt, r.paidAt),
        sql`${ownerPayouts.reference} is not distinct from ${r.reference}`,
        eq(ownerPayouts.createdByUserId, r.userId),
        sql`${ownerPayouts.voidsPayoutId} is null`,
        sql`not exists (select 1 from ${ownerPayouts} v where v.voids_payout_id = ${ownerPayouts.id})`,
        gte(ownerPayouts.createdAt, r.since)
      )
    )
    .limit(1);
  return row ?? null;
}

/** The row that voids this one, if any. */
export async function findVoidOf(q: Queryable, payoutId: string): Promise<{ id: string } | null> {
  const [row] = await q
    .select({ id: ownerPayouts.id })
    .from(ownerPayouts)
    .where(eq(ownerPayouts.voidsPayoutId, payoutId));
  return row ?? null;
}

/**
 * HELD rows of one trip boat that can still be pulled back, newest first.
 * `whose` limits them to one owner's rows, or to everyone's but one.
 */
export async function heldRowsForReversal(
  q: Queryable,
  tripBoatId: string,
  whose?: { ownerAccountId: string } | { exceptOwnerAccountId: string }
): Promise<
  {
    id: string;
    ownerAccountId: string;
    transferId: string;
    amountCents: number;
    reversedCents: number;
  }[]
> {
  const rows = await q
    .select({
      id: ownerPayouts.id,
      ownerAccountId: ownerPayouts.ownerAccountId,
      transferId: ownerPayouts.stripeTransferId,
      amountCents: ownerPayouts.amountCents,
      reversedCents: ownerPayouts.reversedCents,
    })
    .from(ownerPayouts)
    .where(
      and(
        eq(ownerPayouts.tripBoatId, tripBoatId),
        eq(ownerPayouts.status, "HELD"),
        whose && "ownerAccountId" in whose
          ? eq(ownerPayouts.ownerAccountId, whose.ownerAccountId)
          : undefined,
        whose && "exceptOwnerAccountId" in whose
          ? sql`${ownerPayouts.ownerAccountId} <> ${whose.exceptOwnerAccountId}`
          : undefined
      )
    )
    .orderBy(desc(ownerPayouts.createdAt), desc(ownerPayouts.id));
  return rows.flatMap((r) =>
    r.transferId && r.amountCents > r.reversedCents ? [{ ...r, transferId: r.transferId }] : []
  );
}

/**
 * HELD money for owners who don't own the trip boat any more (a boat swap or
 * an owner change), per trip boat. It's pulled back so the current owner is
 * paid instead. Every trip boat when `tripBoatIds` is null.
 */
export async function heldForPreviousOwners(
  q: Queryable,
  tripBoatIds: string[] | null
): Promise<{ tripBoatId: string; tripId: string; currentOwnerAccountId: string; cents: number }[]> {
  if (tripBoatIds?.length === 0) return [];
  return q
    .select({
      tripBoatId: ownerPayouts.tripBoatId,
      tripId: tripBoats.tripId,
      currentOwnerAccountId: tripBoats.ownerAccountId,
      cents: sql<number>`sum(${netOf()})`.mapWith(Number),
    })
    .from(ownerPayouts)
    .innerJoin(tripBoats, eq(tripBoats.id, ownerPayouts.tripBoatId))
    .where(
      and(
        eq(ownerPayouts.status, "HELD"),
        sql`${ownerPayouts.ownerAccountId} <> ${tripBoats.ownerAccountId}`,
        tripBoatIds ? inArray(ownerPayouts.tripBoatId, tripBoatIds) : undefined
      )
    )
    .groupBy(ownerPayouts.tripBoatId, tripBoats.tripId, tripBoats.ownerAccountId);
}

/**
 * Current owners' lines with more held than is owed now: the excess is pulled
 * back (owner pay went down, or was removed). Any trip date: a cancelled
 * future trip gives its excess back as soon as Stripe allows.
 */
export async function linesHoldingTooMuch(q: Queryable, now: Date): Promise<PayoutLine[]> {
  const lines = await loadLines(
    q,
    sql`exists (select 1 from ${ownerPayouts} p where p.trip_boat_id = ${tripBoats.id}
      and p.owner_account_id = ${tripBoats.ownerAccountId} and p.status = 'HELD')`,
    now
  );
  return lines.filter((l) => l.position.heldCents > 0 && l.position.uncoveredCents < 0);
}

/** HELD rows of one owner on these trip boats, in id order: what one release sends to their bank. */
export async function heldRowsForRelease(
  q: Queryable,
  ownerAccountId: string,
  tripBoatIds: string[]
): Promise<{ id: string; tripBoatId: string; netCents: number; updatedAt: Date }[]> {
  if (tripBoatIds.length === 0) return [];
  return q
    .select({
      id: ownerPayouts.id,
      tripBoatId: ownerPayouts.tripBoatId,
      netCents: netOf(),
      updatedAt: ownerPayouts.updatedAt,
    })
    .from(ownerPayouts)
    .where(
      and(
        inArray(ownerPayouts.tripBoatId, tripBoatIds),
        eq(ownerPayouts.ownerAccountId, ownerAccountId),
        eq(ownerPayouts.status, "HELD")
      )
    )
    .orderBy(asc(ownerPayouts.id));
}

/**
 * Money held for trips that are over, for owners Stripe has stopped paying out
 * to (it wants more details from them): it can't reach their bank.
 */
export async function heldForPausedOwners(
  q: Queryable,
  endedBefore: Date,
  readyOwnerAccountIds: string[]
): Promise<
  { ownerAccountId: string; ownerName: string; tripBoatId: string; tripId: string; cents: number }[]
> {
  return q
    .select({
      ownerAccountId: ownerPayouts.ownerAccountId,
      ownerName: ownerAccounts.name,
      tripBoatId: ownerPayouts.tripBoatId,
      tripId: tripBoats.tripId,
      cents: sql<number>`sum(${netOf()})`.mapWith(Number),
    })
    .from(ownerPayouts)
    .innerJoin(tripBoats, eq(tripBoats.id, ownerPayouts.tripBoatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerPayouts.ownerAccountId))
    .where(
      and(
        eq(ownerPayouts.status, "HELD"),
        eq(ownerPayouts.ownerAccountId, tripBoats.ownerAccountId),
        lt(tripBoats.endsAt, endedBefore),
        readyOwnerAccountIds.length > 0
          ? notInArray(ownerPayouts.ownerAccountId, readyOwnerAccountIds)
          : undefined
      )
    )
    .groupBy(
      ownerPayouts.ownerAccountId,
      ownerAccounts.name,
      ownerPayouts.tripBoatId,
      tripBoats.tripId
    );
}

/** Transfers still PENDING since before `createdBefore`: cut off before their row was saved. */
export async function stuckPendingTransfers(
  q: Queryable,
  createdBefore: Date
): Promise<{ id: string; tripBoatId: string; ownerAccountId: string; createdAt: Date }[]> {
  return q
    .select({
      id: ownerPayouts.id,
      tripBoatId: ownerPayouts.tripBoatId,
      ownerAccountId: ownerPayouts.ownerAccountId,
      createdAt: ownerPayouts.createdAt,
    })
    .from(ownerPayouts)
    .where(and(eq(ownerPayouts.status, "PENDING"), lt(ownerPayouts.createdAt, createdBefore)))
    .orderBy(asc(ownerPayouts.createdAt));
}

/** The rows one bank deposit paid out (stripe_payout_id), with their trips. */
export async function rowsForStripePayout(
  q: Queryable,
  stripePayoutId: string
): Promise<
  {
    id: string;
    tripBoatId: string;
    tripId: string;
    ownerAccountId: string;
    status: string;
    netCents: number;
  }[]
> {
  return q
    .select({
      id: ownerPayouts.id,
      tripBoatId: ownerPayouts.tripBoatId,
      tripId: tripBoats.tripId,
      ownerAccountId: ownerPayouts.ownerAccountId,
      status: ownerPayouts.status,
      netCents: netOf(),
    })
    .from(ownerPayouts)
    .innerJoin(tripBoats, eq(tripBoats.id, ownerPayouts.tripBoatId))
    .where(eq(ownerPayouts.stripePayoutId, stripePayoutId))
    .orderBy(asc(ownerPayouts.id));
}
