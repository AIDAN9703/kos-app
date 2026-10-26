import { mulBps, sumCents } from "./cents";
import { paidCents } from "./paid";
import { tripTotalCents } from "./lines";
import type { Bps, Cents, TripMoneyFacts } from "./types";

/** What a trip earns KOS (rules 15.2, 15.3; PORTALS 2.2 and 8.2). */
export interface TripEconomics {
  grossCents: Cents;
  taxCents: Cents;
  ownerPayCents: Cents;
  captainCostCents: Cents;
  addOnCostCents: Cents;
  tripCostCents: Cents;
  kosKeepsCents: Cents;
  commissionCents: Cents;
  /**
   * No commission is recorded, so commissionCents is the brought broker's
   * rate of KOS keeps: an estimate until commissions are locked (wave 5).
   */
  commissionEstimated: boolean;
  stripeFeesCents: Cents;
  kosNetCents: Cents;
}

/**
 * - gross: the total; what was kept (paid) when CANCELLED; 0 when LOST
 * - KOS keeps = gross − tax − owner pay − captain cost − add-on costs − trip costs
 * - commission: the recorded commissions (not CANCELLED); with none, the
 *   brought broker's rate of KOS keeps when `broughtRateBps` is given (PORTALS
 *   8.2, open question 4: only the broker who brought it earns, for now)
 * - KOS net = KOS keeps − commission − Stripe fees
 *
 * A LOST trip never sailed and was never paid, so it carries no costs either:
 * owner pay set for its quote, say, was never owed. Owner pay counts every
 * owner's boat on the trip, dropped ones too (their pay is decided like a
 * cancellation); a KOS fleet boat pays no owner, so a legacy owner pay
 * stored on one counts as 0, as the money card and setOwnerPay have it. Add-on costs are every line's kos_cost_cents. Stripe fees
 * are those on SUCCEEDED payments: Stripe keeps them even after a refund.
 */
export function tripEconomics(
  f: TripMoneyFacts,
  o: { broughtRateBps?: Bps | null } = {}
): TripEconomics {
  const lost = f.stage === "LOST";
  const counted = (cents: Cents): Cents => (lost ? 0 : cents);
  const grossCents = lost ? 0 : f.stage === "CANCELLED" ? paidCents(f) : tripTotalCents(f.lines);
  const taxCents = counted(
    sumCents(f.lines.filter((l) => l.kind === "TAX").map((l) => l.amountCents))
  );
  const ownerPayCents = counted(
    sumCents(f.boats.map((b) => (b.ownerIsHouse ? 0 : (b.ownerPayCents ?? 0))))
  );
  const captainCostCents = counted(sumCents(f.boats.map((b) => b.captainCostCents ?? 0)));
  const addOnCostCents = counted(sumCents(f.lines.map((l) => l.kosCostCents ?? 0)));
  const tripCostCents = counted(sumCents(f.costs.map((c) => c.amountCents)));
  const kosKeepsCents =
    grossCents - taxCents - ownerPayCents - captainCostCents - addOnCostCents - tripCostCents;
  const recorded = f.commissions.filter((c) => c.status !== "CANCELLED");
  const rate = o.broughtRateBps ?? null;
  const commissionEstimated = recorded.length === 0 && rate !== null;
  const commissionCents = counted(
    commissionEstimated
      ? commissionAmountCents(kosKeepsCents, rate)
      : sumCents(recorded.map((c) => c.amountCents))
  );
  const stripeFeesCents = sumCents(
    f.payments.filter((p) => p.state === "SUCCEEDED").map((p) => p.stripeFeeCents ?? 0)
  );
  return {
    grossCents,
    taxCents,
    ownerPayCents,
    captainCostCents,
    addOnCostCents,
    tripCostCents,
    kosKeepsCents,
    commissionCents,
    commissionEstimated,
    stripeFeesCents,
    kosNetCents: kosKeepsCents - commissionCents - stripeFeesCents,
  };
}

/** A broker's share of KOS keeps on the trip (rule 2.6). Nothing on a loss. */
export function commissionAmountCents(kosKeepsCents: Cents, rateBps: Bps): Cents {
  return mulBps(Math.max(0, kosKeepsCents), rateBps);
}
