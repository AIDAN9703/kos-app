import "server-only";

import { db } from "@/database/client";
import { openableTrips } from "@/features/trips/domain/staff-scope";
import { tripStaffOf } from "@/features/trips/queries/trip-staff.reads";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { localDate } from "@/shared/domain/local-time";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { commissionTotals } from "@/shared/money";
import { markCommissionsPaidSchema } from "./commission.validation";
import type { BrokerEarningsVM, BrokerRatesVM, CommissionsBoardVM } from "./commissions.types";
import { brokerCommissions, earningsLines, owedCents, payrollMonth } from "./domain/commission-lines";
import { notEarning } from "./domain/broker-rates";
import { parseMonth, shiftMonth } from "./domain/commission-words";
import { getBrokerOfUser, listBrokers, loginIsAdmin } from "./queries/brokers.reads";
import { loadBrokerTotals, loadCommissionLines, owedOf } from "./queries/commission-lines.reads";
import { payCommissions } from "./use-cases";

/**
 * Commissions (PORTALS 9.9, 5.1, 10.1 rows 34–35): what brokers are owed and
 * were paid, worked out from each trip's money now (loadCommissionLines, the
 * Broker panel's rule too), and Mark paid.
 * - Money > Commissions and its Broker rates: commission:view-all (admins).
 * - A broker's own Earnings: commission:view-own, their broker record only.
 * - Mark paid: commission:manage (super admins). A broker's rate and Zelle
 *   are edited on their person page (brokers.data.ts).
 */

/** Money > Commissions: every broker's lines, and the payroll list for `month` ("YYYY-MM"; a bad one is ignored). */
export async function getCommissionsBoard(o: { month?: unknown } = {}): Promise<CommissionsBoardVM> {
  const me = await assertCan({ commission: ["view-all"] });
  const now = new Date();
  const today = localDate(now, DEFAULT_TIMEZONE);
  const { rows, lines } = await loadCommissionLines(db, {}, now);
  const brokers = brokerCommissions(rows, lines, today);
  const payroll = brokers.some((b) => b.isTeam) ? payrollMonth(brokers, today, parseMonth(o.month)) : null;
  return {
    today,
    brokers,
    payroll: payroll && {
      ...payroll,
      prevMonth: shiftMonth(payroll.month, -1),
      nextMonth: shiftMonth(payroll.month, 1),
    },
    owedCents: owedCents(lines),
    canPay: can(me, { commission: ["manage"] }),
  };
}

/**
 * Broker rates, read-only: each active broker who can earn (an outside
 * broker who signs in, not an admin), those with no commission yet too, and
 * any other active record still owed something (by Commissions' own rule,
 * loadBrokerTotals), other than the team's and admins'. Each opens the
 * broker's page, where a super admin sets the rate.
 */
export async function getBrokerRates(): Promise<BrokerRatesVM> {
  await assertCan({ commission: ["view-all"] });
  const rows = await listBrokers(db);
  const totals = await loadBrokerTotals(db, {}, new Date());
  const owed = (brokerId: string) => {
    const t = totals.get(brokerId);
    return t !== undefined && owedOf(t) > 0;
  };
  return {
    brokers: rows
      .map((b) => ({ b, why: notEarning(b) }))
      .filter(({ b, why }) => why === null || (why === "no-login" && owed(b.id)))
      .map(({ b, why }) => ({
        brokerId: b.id,
        name: b.name,
        href: `/admin/people/${b.userId ?? b.id}`,
        rateBps: b.defaultCommissionBps,
        notEarning: why,
      })),
  };
}

/** The Commissions pill's total: everything still owed to brokers, estimates included. */
export async function getCommissionsOwedCents(): Promise<number> {
  await assertCan({ commission: ["view-all"] });
  const { lines } = await loadCommissionLines(db, {}, new Date());
  return owedCents(lines);
}

/**
 * The signed-in broker's own Earnings. Null when their login has no broker
 * record (there's nothing to earn on yet). A team record, or an admin's,
 * earns nothing new (notEarning): its older lines still list.
 */
export async function getMyEarnings(): Promise<BrokerEarningsVM | null> {
  const me = await assertCan({ commission: ["view-own"] });
  const broker = await getBrokerOfUser(db, me.id);
  if (!broker) return null;
  const why = notEarning({ ...broker, loginIsAdmin: await loginIsAdmin(db, me.id) });
  const now = new Date();
  const today = localDate(now, DEFAULT_TIMEZONE);
  const { lines } = await loadCommissionLines(db, { brokerId: broker.id }, now);
  const shown = earningsLines(lines, today);
  const tripIds = shown.map((l) => l.tripId);
  const opens = openableTrips(tripIds, await tripStaffOf(db, tripIds), { userId: me.id, viewAll: false });
  return {
    broker: { rateBps: broker.defaultCommissionBps, notEarning: why, zelleContact: broker.zelleContact },
    today,
    totals: commissionTotals(shown, today),
    lines: shown,
    opensTripIds: tripIds.filter((id) => opens.has(id)),
  };
}

/** Mark paid: one broker's commissions, by Zelle (outside) or through payroll (team). */
export async function markCommissionsPaid(raw: unknown): Promise<{ paidCents: number; count: number }> {
  const me = await assertCan({ commission: ["manage"] });
  const input = parseOrThrow(markCommissionsPaidSchema, raw);
  return runUseCase(
    payCommissions,
    {
      brokerId: input.brokerId,
      commissionIds: input.commissionIds,
      paidOn: input.paidOn,
      reference: input.reference,
    },
    staffActor(me)
  );
}
