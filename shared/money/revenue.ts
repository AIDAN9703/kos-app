import { mulBps, sumCents } from "./cents";
import { paidCents } from "./paid";
import { tripTotalCents } from "./lines";
import type { Bps, Cents, TripMoneyFacts } from "./types";

/** What a trip earns KOS (rules 15.2, 15.3). */
export interface TripEconomics {
  grossCents: Cents;
  taxCents: Cents;
  ownerPayCents: Cents;
  captainCostCents: Cents;
  addOnCostCents: Cents;
  tripCostCents: Cents;
  kosRevenueCents: Cents;
  commissionCents: Cents;
  stripeFeesCents: Cents;
  kosKeepsCents: Cents;
}

/**
 * - gross: the total; what was kept (paid) when CANCELLED; 0 when LOST
 * - revenue = gross − tax − owner pay − captain cost − add-on costs − trip costs
 * - what KOS keeps = revenue − commissions (not CANCELLED) − Stripe fees
 *
 * A LOST trip never sailed and was never paid, so it carries no costs either:
 * owner pay set for its quote, say, was never owed. Owner pay counts every
 * boat on the trip, dropped ones too (their pay is decided like a
 * cancellation). Add-on costs are every line's kos_cost_cents. Stripe fees
 * are those on SUCCEEDED payments: Stripe keeps them even after a refund.
 */
export function tripEconomics(f: TripMoneyFacts): TripEconomics {
  const lost = f.stage === "LOST";
  const counted = (cents: Cents): Cents => (lost ? 0 : cents);
  const grossCents = lost ? 0 : f.stage === "CANCELLED" ? paidCents(f) : tripTotalCents(f.lines);
  const taxCents = counted(
    sumCents(f.lines.filter((l) => l.kind === "TAX").map((l) => l.amountCents))
  );
  const ownerPayCents = counted(sumCents(f.boats.map((b) => b.ownerPayCents ?? 0)));
  const captainCostCents = counted(sumCents(f.boats.map((b) => b.captainCostCents ?? 0)));
  const addOnCostCents = counted(sumCents(f.lines.map((l) => l.kosCostCents ?? 0)));
  const tripCostCents = counted(sumCents(f.costs.map((c) => c.amountCents)));
  const kosRevenueCents =
    grossCents - taxCents - ownerPayCents - captainCostCents - addOnCostCents - tripCostCents;
  const commissionCents = counted(
    sumCents(f.commissions.filter((c) => c.status !== "CANCELLED").map((c) => c.amountCents))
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
    kosRevenueCents,
    commissionCents,
    stripeFeesCents,
    kosKeepsCents: kosRevenueCents - commissionCents - stripeFeesCents,
  };
}

/** A broker's share of KOS's revenue on the trip (rule 2.6). Nothing on a loss. */
export function commissionAmountCents(kosRevenueCents: Cents, rateBps: Bps): Cents {
  return mulBps(Math.max(0, kosRevenueCents), rateBps);
}
