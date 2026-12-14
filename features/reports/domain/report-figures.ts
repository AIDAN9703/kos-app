import { kosKeepsByBoat } from "@/features/money/domain/boat-keeps";
import { BOOKED_STAGES } from "@/shared/domain/values";
import {
  cancellationOwnerShareCents,
  formatCents,
  keptCents,
  sumCents,
  totalBeforeCreditsCents,
  type Cents,
  type TripMoneyFacts,
} from "@/shared/money";

/**
 * What's left of the old report figures: the boat page's header figures
 * (PORTALS 9.8) and, for Needs you, the owner-pay suggestion on a cancelled
 * trip. Every amount comes from shared/money, so the boat page and the trip
 * page can't disagree. No database here, so the rules are tested on their own.
 */

/** What a boat's own lines charge: the charter, cleaning, its add-ons and other lines on it. */
const BOAT_CHARGE_KINDS = new Set(["CHARTER", "CLEANING", "ADD_ON", "OTHER"]);

/**
 * One boat's figures over some trips, for the boat page's header (PORTALS
 * 9.8, "Booked this year", "KOS keeps this year"). `tripBoatIds` are the
 * boat's places on those trips.
 * - booked: what the boat's own lines charge (charter, cleaning, add-ons,
 *   other) on booked trips, before the trip's discount, fee and tax
 * - KOS keeps: the boat's share of each trip's KOS keeps (kosKeepsByBoat), a
 *   cancelled trip's kept money included, as the fleet leaderboard counts it
 * - trips: the booked ones the boat is on
 */
export function boatFigures(
  trips: readonly TripMoneyFacts[],
  tripBoatIds: ReadonlySet<string>
): { trips: number; bookedCents: Cents; kosKeepsCents: Cents } {
  let count = 0;
  const booked: Cents[] = [];
  const keeps: Cents[] = [];
  for (const facts of trips) {
    if (!facts.boats.some((b) => tripBoatIds.has(b.tripBoatId))) continue;
    if (BOOKED_STAGES.includes(facts.stage)) {
      count += 1;
      for (const l of facts.lines) {
        if (l.tripBoatId && tripBoatIds.has(l.tripBoatId) && BOAT_CHARGE_KINDS.has(l.kind)) {
          booked.push(l.amountCents);
        }
      }
    }
    for (const share of kosKeepsByBoat(facts)) {
      if (tripBoatIds.has(share.tripBoatId)) keeps.push(share.cents);
    }
  }
  return { trips: count, bookedCents: sumCents(booked), kosKeepsCents: sumCents(keeps) };
}

/**
 * The owner pay staff are asked to confirm once a trip is cancelled (rule
 * 9.3, risk 15): for each boat whose pay waits on the cancellation
 * (`waiting`: its payoutHold is CANCELLED_AWAITING_DECISION), the owner's
 * share of what KOS kept, as the payouts screen suggests it. House boats and
 * boats with no owner pay have nothing to decide.
 */
export function cancellationSuggestions(
  facts: TripMoneyFacts,
  waiting: ReadonlySet<string>
): { tripBoatId: string; cents: Cents }[] {
  const totalBefore = totalBeforeCreditsCents(facts.lines);
  const kept = Math.max(0, keptCents(facts));
  return facts.boats.flatMap((b) =>
    waiting.has(b.tripBoatId) && !b.ownerIsHouse && b.ownerPayCents !== null
      ? [
          {
            tripBoatId: b.tripBoatId,
            cents: cancellationOwnerShareCents({
              ownerPayCents: b.ownerPayCents,
              totalBeforeCreditsCents: totalBefore,
              keptCents: kept,
            }),
          },
        ]
      : []
  );
}

/** "suggested $450.00", or "suggested $450.00 for Azimut 55, $0.00 for Sea Ray"; null for none. */
export function suggestedPayWords(
  suggestions: readonly { boatName: string; cents: Cents }[]
): string | null {
  if (suggestions.length === 0) return null;
  const amounts =
    suggestions.length === 1
      ? formatCents(suggestions[0].cents)
      : suggestions.map((s) => `${formatCents(s.cents)} for ${s.boatName}`).join(", ");
  return `suggested ${amounts}`;
}
