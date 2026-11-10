import type { Queryable } from "@/database/client";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { localDate } from "@/shared/domain/local-time";
import { commissionTotals, type CommissionTotals } from "@/shared/money";
import {
  commissionLines,
  earningsLines,
  tripBases,
  type CommissionLine,
} from "../domain/commission-lines";
import { listCommissionLines, type CommissionLineRow } from "./commissions.reads";

/** Paid lines this far back cover "paid this year" in any time zone. */
const PAID_LOOKBACK_MS = 400 * 86_400_000;

/**
 * The commission lines Money > Commissions, a broker's Earnings and the
 * Broker panel all show, one rule for all three: what's owed (never
 * cancelled) and what was paid lately, each unpaid line worked out from its
 * trip's money as of `now` (a Lost trip's drop out); paid lines are what
 * was paid. With `brokerId`, one broker's.
 */
export async function loadCommissionLines(
  q: Queryable,
  o: { brokerId?: string },
  now: Date
): Promise<{ rows: CommissionLineRow[]; lines: CommissionLine[] }> {
  const rows = await listCommissionLines(q, {
    ...o,
    paidSince: new Date(now.getTime() - PAID_LOOKBACK_MS),
  });
  const facts = await loadTripMoneyFacts(
    q,
    rows.filter((r) => r.status === "OWED").map((r) => r.tripId)
  );
  return { rows, lines: commissionLines(rows, tripBases(facts), now) };
}

/**
 * Each broker's totals by that rule, today on the team's calendar (their
 * Earnings' lines: what's owed and this year's paid): the Broker panel's,
 * People > Brokers' and Broker rates' figures. A broker with no line isn't
 * in the map. With `brokerId`, one broker's.
 */
export async function loadBrokerTotals(
  q: Queryable,
  o: { brokerId?: string },
  now: Date
): Promise<Map<string, CommissionTotals>> {
  const today = localDate(now, DEFAULT_TIMEZONE);
  const { lines } = await loadCommissionLines(q, o, now);
  const byBroker = new Map<string, CommissionLine[]>();
  for (const line of lines) {
    const list = byBroker.get(line.brokerId);
    if (list) list.push(line);
    else byBroker.set(line.brokerId, [line]);
  }
  return new Map(
    [...byBroker].map(([brokerId, list]) => [
      brokerId,
      commissionTotals(earningsLines(list, today), today),
    ])
  );
}

/** What a broker is owed by those totals: the locked lines and the estimates. */
export const owedOf = (t: CommissionTotals): number => t.owedCents + t.estimateCents;
