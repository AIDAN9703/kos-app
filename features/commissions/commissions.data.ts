import "server-only";

import { db } from "@/database/client";
import { openableTrips } from "@/features/trips/domain/staff-scope";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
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
import {
  brokerCommissions,
  commissionLines,
  earningsLines,
  owedCents,
  payrollMonth,
  tripKeeps,
  type CommissionLine,
} from "./domain/commission-lines";
import { notEarning } from "./domain/broker-rates";
import { parseMonth, shiftMonth } from "./domain/commission-words";
import { getBrokerOfUser, listBrokers, loginIsAdmin } from "./queries/brokers.reads";
import { listCommissionLines, type CommissionLineRow } from "./queries/commissions.reads";
import { payCommissions } from "./use-cases";

/**
 * Commissions (PORTALS 9.9, 5.1, 10.1 rows 34–35): what brokers are owed and
 * were paid, worked out from each trip's money now, and Mark paid.
 * - Money > Commissions and its Broker rates: commission:view-all (admins).
 * - A broker's own Earnings: commission:view-own, their broker record only.
 * - Mark paid, and editing a broker's rate: commission:manage (super admins).
 */

/** Paid lines this far back cover "paid this year" in any time zone. */
const PAID_LOOKBACK_MS = 400 * 86_400_000;

async function loadLines(
  o: { brokerId?: string },
  now: Date
): Promise<{ rows: CommissionLineRow[]; lines: CommissionLine[] }> {
  const rows = await listCommissionLines(db, { ...o, paidSince: new Date(now.getTime() - PAID_LOOKBACK_MS) });
  // Only what's unpaid is worked out from the trip's money; paid lines are what was paid.
  const facts = await loadTripMoneyFacts(
    db,
    rows.filter((r) => r.status === "OWED").map((r) => r.tripId)
  );
  return { rows, lines: commissionLines(rows, tripKeeps(facts), now) };
}

/** Money > Commissions: every broker's lines, and the payroll list for `month` ("YYYY-MM"; a bad one is ignored). */
export async function getCommissionsBoard(o: { month?: unknown } = {}): Promise<CommissionsBoardVM> {
  const me = await assertCan({ commission: ["view-all"] });
  const now = new Date();
  const today = localDate(now, DEFAULT_TIMEZONE);
  const { rows, lines } = await loadLines({}, now);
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
 * Broker rates: every active broker record's usual rate and team or outside,
 * the brokers with no commission yet too, and which can't earn. Editable
 * with commission:manage.
 */
export async function getBrokerRates(): Promise<BrokerRatesVM> {
  const me = await assertCan({ commission: ["view-all"] });
  const rows = await listBrokers(db);
  return {
    brokers: rows.map((b) => ({
      brokerId: b.id,
      name: b.name,
      isTeam: b.isTeam,
      rateBps: b.defaultCommissionBps,
      notEarning: notEarning(b),
    })),
    canEdit: can(me, { commission: ["manage"] }),
  };
}

/** The Commissions pill's total: everything still owed to brokers, estimates included. */
export async function getCommissionsOwedCents(): Promise<number> {
  await assertCan({ commission: ["view-all"] });
  const { lines } = await loadLines({}, new Date());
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
  const { lines } = await loadLines({ brokerId: broker.id }, now);
  const shown = earningsLines(lines, today);
  const tripIds = shown.map((l) => l.tripId);
  const opens = openableTrips(tripIds, await tripStaffOf(db, tripIds), { userId: me.id, viewAll: false });
  return {
    broker: { rateBps: broker.defaultCommissionBps, notEarning: why },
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
