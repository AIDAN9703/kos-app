import { payoutDay } from "@/features/owner-payouts/domain/payout-date";
import type { LocalDate } from "@/shared/domain/local-time";
import type { MoneyCardBroker } from "@/shared/money/money-card";
import type { Bps, CommissionFact } from "@/shared/money/types";

/**
 * The commission the broker a trip is assigned to earns, as the money card
 * shows it (PORTALS 8.2, 8.3, open question 4). BROUGHT only: the client's
 * own broker earns it; an admin working a trip earns nothing.
 *
 * Once the trip is booked its commission row carries the rate frozen then
 * (syncTripCommission), and once it's locked the day it's payable. Before
 * that, the broker's usual rate (Broker rates on Money > Commissions) stands
 * in, payable the day after the trip, the same local day the owner is paid
 * (payout-date.ts).
 */

export interface CommissionBroker {
  id: string;
  name: string;
  /** broker.default_commission_bps: their rate, a share of the trip price (B42). */
  defaultCommissionBps: Bps | null;
}

/** The day after the trip's last boat ends, where the trip is; null with no boat on it. */
export function commissionPayableOn(
  boats: readonly { endsAt: Date; removedAt: Date | null }[],
  timezone: string
): LocalDate | null {
  const ends = boats.filter((b) => b.removedAt === null).map((b) => b.endsAt.getTime());
  if (ends.length === 0) return null;
  return payoutDay(new Date(Math.max(...ends)), timezone);
}

/**
 * The money card's broker: whose commission it is, their rate on this trip
 * and what it's a share of, and when it's payable. That's the broker the trip is assigned to, unless
 * another broker's still stands on it (paid, or an old fixed amount): then
 * it's theirs, by name.
 */
export function brokerCommission(i: {
  broker: CommissionBroker | null;
  /** The trip's commission rows: the live one carries the frozen rate and the payable day. */
  commissions?: readonly CommissionFact[];
  /** Brokers' names by id, for a commission that isn't the assignee's. */
  names?: ReadonlyMap<string, string>;
  boats: readonly { endsAt: Date; removedAt: Date | null }[];
  timezone: string;
}): MoneyCardBroker | null {
  const live = i.commissions?.filter((c) => c.status !== "CANCELLED") ?? [];
  const row = live.find((c) => c.brokerId === i.broker?.id) ?? live[0] ?? null;
  const name =
    row?.brokerId !== undefined && row.brokerId !== i.broker?.id
      ? (i.names?.get(row.brokerId) ?? "Another broker")
      : i.broker?.name;
  if (name === undefined) return null;
  return {
    name,
    rateBps: row ? (row.rateBps ?? null) : (i.broker?.defaultCommissionBps ?? null),
    basis: row?.basis ?? "TRIP_PRICE",
    payableOn: row?.payableOn ?? commissionPayableOn(i.boats, i.timezone),
  };
}
