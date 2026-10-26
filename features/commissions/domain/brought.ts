import { payoutDay } from "@/features/owner-payouts/domain/payout-date";
import type { LocalDate } from "@/shared/domain/local-time";
import type { MoneyCardBroker } from "@/shared/money/money-card";
import type { Bps } from "@/shared/money/types";

/**
 * The commission the broker who brought a trip earns, as the money card
 * shows it (PORTALS 8.2, 8.3, open question 4). BROUGHT only: whoever
 * brought the guest earns it; working a trip earns nothing yet.
 *
 * Shown, not stored: commission rows are written and locked in wave 5. Until
 * then the rate is the broker's own rate (their person page), since a trip
 * can't carry a rate of its own, and it's payable the day after the trip,
 * the same local day the owner is paid (payout-date.ts).
 */

export interface BroughtBroker {
  name: string;
  isTeam: boolean;
  /** broker.default_commission_bps: their rate, of KOS keeps. */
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

/** The money card's broker: who brought it, their rate on this trip, and when it's payable. */
export function broughtCommission(i: {
  broker: BroughtBroker | null;
  boats: readonly { endsAt: Date; removedAt: Date | null }[];
  timezone: string;
}): MoneyCardBroker | null {
  if (!i.broker) return null;
  return {
    name: i.broker.name,
    isTeam: i.broker.isTeam,
    rateBps: i.broker.defaultCommissionBps,
    payableOn: commissionPayableOn(i.boats, i.timezone),
  };
}
