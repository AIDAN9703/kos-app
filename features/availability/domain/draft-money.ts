import type { LineKind } from "@/shared/domain/values";
import { percentOf } from "@/shared/money/cents";
import { lowMargin } from "@/shared/money/margin";
import { tripEconomics, type TripEconomics } from "@/shared/money/revenue";
import type { Bps, Cents, TripMoneyFacts } from "@/shared/money/types";

/**
 * What a trip that isn't saved yet would earn KOS: the composer's "Where it
 * goes" and each Free boats card (PORTALS 8.5, 9.4). It runs the saved trip's
 * own rule, tripEconomics, on draft facts (a Quoted trip with no payments),
 * so a quote reads the same before and after it's saved.
 */

export interface DraftLine {
  kind: LineKind;
  amountCents: Cents;
  /** An add-on's cost to KOS (its vendor's price), when it has one. */
  kosCostCents: Cents | null;
}

export interface DraftBoat {
  ownerIsHouse: boolean;
  /** What the owner is paid; null counts as none. A KOS fleet boat pays none. */
  ownerPayCents: Cents | null;
  /** The captain's cost, or the estimate; null counts as none. */
  captainCostCents: Cents | null;
}

export interface DraftEconomics extends TripEconomics {
  /** KOS keeps as a share of what the guest pays ("14.6%"), or null with nothing to pay. */
  keepsPercent: string | null;
  /** KOS keeps is under 8% of what the guest pays: the amber line. */
  lowMargin: boolean;
}

export function draftEconomics(i: {
  lines: readonly DraftLine[];
  boats: readonly DraftBoat[];
  serviceFeeBps: Bps;
  /** The rate of the broker it goes to (their client's), for the commission estimate. */
  brokerRateBps?: Bps | null;
}): DraftEconomics {
  const facts: TripMoneyFacts = {
    tripId: "draft",
    stage: "QUOTED",
    serviceFeeBps: i.serviceFeeBps,
    closedAt: null,
    lines: i.lines.map((l) => ({
      kind: l.kind,
      amountCents: l.amountCents,
      tripBoatId: null,
      kosCostCents: l.kosCostCents,
      refundId: null,
    })),
    payments: [],
    refunds: [],
    disputes: [],
    boats: i.boats.map((b, index) => ({
      tripBoatId: `draft-${index}`,
      ownerAccountId: "draft",
      ownerIsHouse: b.ownerIsHouse,
      ownerPayCents: b.ownerIsHouse ? null : b.ownerPayCents,
      ownerPaySetAt: null,
      captainCostCents: b.captainCostCents,
      startsAt: new Date(0),
      endsAt: new Date(0),
      removedAt: null,
    })),
    costs: [],
    commissions: [],
    schedule: {
      depositBps: 0,
      balanceDueDays: 0,
      balanceDueOn: null,
      firstStartLocalDate: null,
      payLater: false,
    },
  };
  const econ = tripEconomics(facts, { brokerRateBps: i.brokerRateBps ?? null });
  return {
    ...econ,
    keepsPercent: percentOf(econ.kosKeepsCents, econ.grossCents),
    lowMargin: lowMargin(econ.grossCents, econ.kosKeepsCents),
  };
}
