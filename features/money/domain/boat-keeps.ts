import { countedBoats } from "@/shared/domain/trip-dates";
import { MONEY_STAGES } from "@/shared/domain/values";
import {
  splitProportionally,
  sumCents,
  tripEconomics,
  type Cents,
  type TripMoneyFacts,
} from "@/shared/money";

/**
 * A trip's KOS keeps (tripEconomics) shared out between its boats, for the
 * fleet leaderboard. The shares always add up to it.
 * - Each boat first gets its own part: what its own lines, owner pay,
 *   captain cost, add-on costs and the trip costs linked to it add to the
 *   KOS keeps (tripEconomics of just those, so the same costs count).
 * - The rest is shared by what each boat's own lines charge, evenly when
 *   none charge anything: the fee, a discount, tax and costs on the whole
 *   trip, a dropped boat's owner pay, and on a cancelled trip what was kept.
 * Boats still on the trip share it; a trip whose boats were all dropped
 * shares it between them all. A trip that adds nothing (open, lost)
 * gives every boat 0.
 */
export function kosKeepsByBoat(facts: TripMoneyFacts): { tripBoatId: string; cents: Cents }[] {
  const boats = countedBoats(facts.boats);
  if (boats.length === 0) return [];
  if (!MONEY_STAGES.includes(facts.stage)) {
    return boats.map((b) => ({ tripBoatId: b.tripBoatId, cents: 0 }));
  }
  const { kosKeepsCents } = tripEconomics(facts);

  const parts = boats.map((b) => {
    const lines = facts.lines.filter((l) => l.tripBoatId === b.tripBoatId);
    // With no payments, a cancelled trip's gross is 0 here: what it kept is shared below.
    const own = tripEconomics({
      ...facts,
      lines,
      boats: [b],
      costs: facts.costs.filter((c) => c.tripBoatId === b.tripBoatId),
      payments: [],
      refunds: [],
      disputes: [],
      commissions: [],
    }).kosKeepsCents;
    return { own, weight: Math.max(0, sumCents(lines.map((l) => l.amountCents))) };
  });
  const rest = kosKeepsCents - sumCents(parts.map((p) => p.own));
  const even = parts.every((p) => p.weight === 0);
  const shares = splitProportionally(
    rest,
    parts.map((p) => (even ? 1 : p.weight))
  );
  return boats.map((b, i) => ({ tripBoatId: b.tripBoatId, cents: parts[i].own + shares[i] }));
}
