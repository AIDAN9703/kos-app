import "server-only";

import { db } from "@/database/client";
import { unsettledLines } from "@/features/owner-payouts/queries/payouts.reads";
import { markRefundSent } from "@/features/payments/use-cases";
import { DEFAULT_TIMEZONE, localDate, monthOf, teamToday } from "@/shared/domain/local-time";
import { periodRange, type Period, type PeriodPick } from "@/shared/domain/period";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { staffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { cashFigures, isOverdue } from "@/shared/money";
import {
  breakdownRows,
  companyEntryRows,
  financialsCsv,
  financialsFileName,
  financialStatement,
  periodParams,
  sourceShares,
  statementTrips,
} from "./domain/financials";
import { groupToCollect, groupToPay, nextRunTopUpCents, stripeShortRow } from "./domain/money-groups";
import type { FinancialsVM, KeptByKos, ToCollectVM, ToPayVM } from "./money.types";
import {
  addCompanyEntrySchema,
  changeCompanyRecurringSchema,
  markRefundSentSchema,
  voidCompanyEntrySchema,
} from "./money.validation";
import { listCompanyEntries } from "./queries/company-entries.reads";
import {
  balancesOwed,
  bookingsBySource,
  cashRows,
  sailTotals,
  sailTotalsBy,
  sailTrips,
  tripCostsByKind,
  type SailScope,
} from "./queries/finance.reads";
import {
  brokerCommissions,
  companyTotals,
  financialsScope,
  fleetLeaders,
  heldNow,
} from "./queries/financials.reads";
import {
  failedPayoutFacts,
  guestReach,
  ownerPayFacts,
  pendingHandRefunds,
} from "./queries/money.reads";
import { figuresBehind } from "./queries/trip-figures.reads";
import * as moneyUseCases from "./use-cases";
import { kosAvailableCentsFlow } from "./use-cases/stripe-balance.flow";

/**
 * Money (PORTALS 9.9): every dollar someone has to act on, and the period's
 * picture. To collect reads the guest balances the desk already reads; To
 * pay reads the owner payout lines the owner pages already read, plus the
 * guests' hand refunds not sent yet; Financials adds up the trips' stored
 * figures (trip_figures). To collect is every guest's balance
 * (trip:view-all), To pay is owner pay (payout:view), Financials is company
 * figures (trip:view-all and trip:view-economics). Other income and overhead
 * are a super admin's (company:view, company:manage). Commissions has its
 * own door (commissions.data.ts).
 */

/**
 * Guest balances on booked trips, in Overdue, Due this week and Later, with
 * how to send the link. A trip whose figures are being worked out again
 * isn't listed until they are: `behind` says how many there are.
 */
export async function getMoneyToCollect(): Promise<ToCollectVM> {
  await assertCan({ trip: ["view-all"] });
  const now = new Date();
  const [balances, behind] = await Promise.all([balancesOwed(db, {}), figuresBehind(db)]);
  const reach = await guestReach(
    db,
    balances.map((b) => b.tripId)
  );
  const toCollect = groupToCollect(
    balances.map((b) => ({
      ...b,
      tripRef: formatTripRef(b.number),
      overdue: isOverdue({ ...b, today: localDate(now, b.timezone) }),
      contact: reach.get(b.tripId) ?? null,
    })),
    now
  );
  return { ...toCollect, behind };
}

/**
 * To pay: Zelle to send (owner pay and guests' hand refunds), direct deposit
 * to release and released, decisions, and problems (failed payouts, and KOS's
 * Stripe balance short of the next run's top-ups, asked of Stripe only when
 * the run tops anything up and `checkStripe` isn't false: the pill's total
 * doesn't need it). Sending and releasing are a super admin's (payout:manage, payment:refund).
 */
export async function getMoneyToPay(options: { checkStripe?: boolean } = {}): Promise<ToPayVM> {
  const me = await assertCan({ payout: ["view"] });
  const now = new Date();
  const [lines, failed, refunds] = await Promise.all([
    unsettledLines(db, {}, now),
    failedPayoutFacts(db, now),
    pendingHandRefunds(db),
  ]);
  const owners = await ownerPayFacts(db, [
    ...lines.map((l) => l.ownerAccountId),
    ...failed.map((f) => f.ownerAccountId),
  ]);
  const topUpCents = nextRunTopUpCents(lines, now);
  const available = topUpCents > 0 && options.checkStripe !== false ? await kosAvailableCentsFlow() : null;
  return {
    ...groupToPay({
      lines,
      owners,
      failed,
      refunds,
      stripeShort: stripeShortRow(topUpCents, available, now, DEFAULT_TIMEZONE),
      now,
    }),
    canPayOwners: can(me, { payout: ["manage"] }),
    canRefund: can(me, { payment: ["refund"] }),
  };
}

/** The breakdown follows the period: a month's trips, a year's months, all time's years. */
async function breakdownOf(pick: PeriodPick, scope: SailScope): Promise<FinancialsVM["breakdown"]> {
  if (pick.kind === "month") {
    return { grain: "trip", trips: statementTrips(await sailTrips(db, scope)) };
  }
  const grain = pick.kind === "year" ? "month" : "year";
  return { grain, rows: breakdownRows(pick, await sailTotalsBy(db, scope, grain)) };
}

/**
 * Money > Financials (?period, ?region): the trips sailing in the period as
 * one statement, with its breakdown, money in, bookings by source,
 * commissions by broker, and what's held right now. Every figure adds up
 * trip_figures (finance.reads.ts); `behind` counts the trips not in them yet.
 * The dashboard reads the same shared pieces (financials.reads.ts).
 * Needs trip:view-all and trip:view-economics; the company block (other
 * income, overhead, the take) needs company:view and every region, and
 * what's held right now is every region's, so it needs every region too.
 */
export async function getFinancials(raw: {
  period?: unknown;
  region?: unknown;
}): Promise<FinancialsVM> {
  const me = await assertCan({ trip: ["view-all", "view-economics"] });
  const now = new Date();
  const s = await financialsScope(db, periodParams(raw), now);
  const { pick, range, regionId, scope, instants } = s;
  const [all, byFleet, costs, breakdown, cash, booked, brokers, boats, held, behind] =
    await Promise.all([
      sailTotals(db, scope),
      sailTotalsBy(db, scope, "fleet"),
      tripCostsByKind(db, scope),
      breakdownOf(pick, scope),
      cashRows(db, instants),
      bookingsBySource(db, instants),
      brokerCommissions(db, s, now),
      pick.kind === "all" ? null : fleetLeaders(db, scope),
      regionId ? null : heldNow(db, now),
      figuresBehind(db),
    ]);
  const statement = financialStatement(all, byFleet, costs);
  return {
    period: pick,
    regionId,
    regions: s.regionChoices,
    behind,
    statement,
    company:
      can(me, { company: ["view"] }) && !regionId
        ? await companyBlock(me, pick, range, statement.all.kosNetCents, now)
        : null,
    breakdown,
    cash: cashFigures(cash),
    sources: sourceShares(booked),
    brokers,
    boats:
      boats?.map((b) => ({
        boatId: b.boatId,
        name: b.boatName,
        trips: b.trips,
        kosKeepsCents: b.kosKeepsCents,
      })) ?? null,
    now: held,
  };
}

/** Other income, overhead and the take over the period, with the month's entries. */
async function companyBlock(
  me: SessionUser,
  pick: PeriodPick,
  range: Period,
  kosNetCents: number,
  now: Date
): Promise<NonNullable<FinancialsVM["company"]>> {
  const thisMonth = monthOf(teamToday(now));
  const [{ figures, recurring }, entries] = await Promise.all([
    companyTotals(db, range, kosNetCents, thisMonth),
    pick.kind === "month" ? listCompanyEntries(db, range) : null,
  ]);
  return {
    ...figures,
    canManage: can(me, { company: ["manage"] }),
    entries: entries ? companyEntryRows(entries, recurring, range, thisMonth) : null,
  };
}

/** Financials as the accountant's CSV: a line per trip sailing in the period, then the total. */
export async function getFinancialsCsv(raw: {
  period?: unknown;
  region?: unknown;
}): Promise<{ fileName: string; csv: string }> {
  await assertCan({ trip: ["view-all", "view-economics"] });
  const { pick, regions, scope } = await financialsScope(db, periodParams(raw), new Date());
  const rows = await sailTrips(db, scope);
  return {
    fileName: financialsFileName(pick),
    csv: financialsCsv(rows, new Map(regions.map((r) => [r.id, r.name]))),
  };
}

/** KOS fleet's face, "Kept by KOS" (PORTALS 9.7): Financials' KOS fleet column for this month. */
export async function getKeptByKosThisMonth(): Promise<KeptByKos> {
  await assertCan({ trip: ["view-all", "view-economics"] });
  const month = monthOf(teamToday(new Date()));
  const byFleet = await sailTotalsBy(db, periodRange({ kind: "month", month }), "fleet");
  const fleet = byFleet.find((r) => r.key);
  return { month, trips: fleet?.trips ?? 0, kosKeepsCents: fleet?.kosKeepsCents ?? 0 };
}

/** Mark sent: a guest's refund paid back by hand went out (payment:refund, a super admin's). */
export async function markHandRefundSent(
  raw: unknown
): Promise<{ tripId: string; amountCents: number; alreadySent: boolean }> {
  const me = await assertCan({ payment: ["refund"] });
  const input = parseOrThrow(markRefundSentSchema, raw);
  return runUseCase(markRefundSent, input, staffActor(me));
}

/** Add other income or overhead: once on a day, or every month from that day's month (company:manage). */
export async function addCompanyEntry(raw: unknown): Promise<{ id: string }> {
  const me = await assertCan({ company: ["manage"] });
  return runUseCase(
    moneyUseCases.addCompanyEntry,
    parseOrThrow(addCompanyEntrySchema, raw),
    staffActor(me)
  );
}

/** Remove a one-off entry entered by mistake (company:manage). */
export async function voidCompanyEntry(raw: unknown): Promise<void> {
  const me = await assertCan({ company: ["manage"] });
  await runUseCase(
    moneyUseCases.voidCompanyEntry,
    parseOrThrow(voidCompanyEntrySchema, raw),
    staffActor(me)
  );
}

/** Change a monthly amount from a month, or end it (company:manage). */
export async function changeCompanyRecurring(raw: unknown): Promise<void> {
  const me = await assertCan({ company: ["manage"] });
  await runUseCase(
    moneyUseCases.changeCompanyRecurring,
    parseOrThrow(changeCompanyRecurringSchema, raw),
    staffActor(me)
  );
}
