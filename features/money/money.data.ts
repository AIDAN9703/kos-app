import "server-only";

import { db } from "@/database/client";
import { unsettledLines } from "@/features/owner-payouts/queries/payouts.reads";
import { markRefundSent } from "@/features/payments/use-cases";
import { outstandingBalances, sailingIn } from "@/features/reports/queries/dashboard.reads";
import { monthOf } from "@/features/reports/queries/report-figures";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { groupToCollect, groupToPay, nextRunTopUpCents, stripeShortRow } from "./domain/money-groups";
import { moneyReport, reportCsv, reportFileName } from "./domain/money-report";
import type { MoneyReport, ReportFigures, ToCollect, ToPayVM } from "./money.types";
import { markRefundSentSchema, reportMonthSchema } from "./money.validation";
import {
  activeRegions,
  boatNamesByTrip,
  failedPayoutFacts,
  guestReach,
  ownerPayFacts,
  pendingHandRefunds,
} from "./queries/money.reads";
import { kosAvailableCentsFlow } from "./use-cases/stripe-balance.flow";

/**
 * Money (PORTALS 9.9): every dollar someone has to act on, and the month's
 * picture. To collect reads the guest balances the desk already reads; To
 * pay reads the owner payout lines the owner pages already read, plus the
 * guests' hand refunds not sent yet; Report reads the trips sailing in a
 * month, through tripEconomics. To collect is every guest's balance
 * (trip:view-all), To pay is owner pay (payout:view), Report is company
 * figures (trip:view-all and trip:view-economics). Commissions has its own
 * door (commissions.data.ts).
 */

/** Guest balances on booked trips, in Overdue, Due this week and Later, with how to send the link. */
export async function getMoneyToCollect(): Promise<ToCollect> {
  await assertCan({ trip: ["view-all"] });
  const now = new Date();
  const balances = await outstandingBalances(db, now);
  const reach = await guestReach(
    db,
    balances.map((b) => b.tripId)
  );
  return groupToCollect(
    balances.map((b) => ({ ...b, contact: reach.get(b.tripId) ?? null })),
    now
  );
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

/** "YYYY-MM" this month, in the team's zone. */
const thisMonth = () => monthOf(new Date(), DEFAULT_TIMEZONE);

async function loadReport(month: string): Promise<MoneyReport> {
  const [sailing, regions] = await Promise.all([
    sailingIn(db, [month], DEFAULT_TIMEZONE, undefined),
    activeRegions(db),
  ]);
  const names = await boatNamesByTrip(
    db,
    sailing.map((s) => s.trip.id)
  );
  return moneyReport(
    month,
    sailing.map(({ trip, facts }) => ({
      tripId: trip.id,
      number: trip.number,
      stage: trip.stage,
      regionId: trip.regionId,
      timezone: trip.timezone,
      customerName: trip.customerName,
      firstStartAt: trip.firstStartAt,
      facts,
      boatNames: names.get(trip.id) ?? [],
    })),
    regions
  );
}

/** Money > Report for a month ("YYYY-MM", this month when left out): trips by the month they sail. */
export async function getMoneyReport(rawMonth: unknown): Promise<MoneyReport> {
  await assertCan({ trip: ["view-all", "view-economics"] });
  const month = parseOrThrow(reportMonthSchema, rawMonth) ?? thisMonth();
  return loadReport(month);
}

/** The Report as the accountant's CSV. */
export async function getMoneyReportCsv(rawMonth: unknown): Promise<{ fileName: string; csv: string }> {
  await assertCan({ trip: ["view-all", "view-economics"] });
  const month = parseOrThrow(reportMonthSchema, rawMonth) ?? thisMonth();
  return { fileName: reportFileName(month), csv: reportCsv(await loadReport(month)) };
}

/** KOS fleet's face, "Kept by KOS" (PORTALS 9.7): the Report's KOS fleet column for this month. */
export async function getKeptByKosThisMonth(): Promise<{ month: string; fleet: ReportFigures }> {
  await assertCan({ trip: ["view-all", "view-economics"] });
  const month = thisMonth();
  return { month, fleet: (await loadReport(month)).fleet };
}

/** Mark sent: a guest's refund paid back by hand went out (payment:refund, a super admin's). */
export async function markHandRefundSent(
  raw: unknown
): Promise<{ tripId: string; amountCents: number; alreadySent: boolean }> {
  const me = await assertCan({ payment: ["refund"] });
  const input = parseOrThrow(markRefundSentSchema, raw);
  return runUseCase(markRefundSent, input, staffActor(me));
}
