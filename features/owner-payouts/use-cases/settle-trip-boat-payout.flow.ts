import { db } from "@/database/client";
import { alertTeam } from "@/features/messaging/alerts";
import { systemActor } from "@/shared/lib/auth/actor";
import { formatCents } from "@/shared/money";
import { payoutLines } from "../queries/payouts.reads";
import { reverseHeld } from "./money-moves.flow";
import { awaitsDecision, tripDay } from "./payout-rules";

const ACTOR = systemActor("owner-payouts:settle");

/**
 * After owner pay changes (setOwnerPay, after commit): money held in the
 * owner's Stripe balance above the new amount comes back to KOS right away.
 * A gap the other way is made up by the daily run, once the trip is over.
 * Pay already in the owner's bank above the new amount can't be pulled back:
 * the team is told to settle it by hand. Nothing moves while the pay still
 * waits for a decision. Never throws.
 */
export async function settleTripBoatPayoutFlow(tripBoatId: string, why: string): Promise<void> {
  try {
    const [line] = await payoutLines(db, { tripBoatIds: [tripBoatId] }, new Date());
    if (!line || awaitsDecision(line.hold)) return;
    const excess = Math.min(line.position.heldCents, -line.position.uncoveredCents);
    if (excess > 0) {
      const moved = await reverseHeld(
        tripBoatId,
        { kind: "above-pay", ownerAccountId: line.ownerAccountId },
        why,
        ACTOR
      );
      if (moved.stuckCents > 0 || moved.unrecordedCents > 0) {
        await alertTeam({
          kind: "payout_reverse",
          subject: "An owner still holds more than their pay",
          heading: "Owner money to pull back",
          lines: [
            { label: "Trip", value: `${line.tripRef} · ${tripDay(line)}` },
            {
              label: "Still held (tried again daily)",
              value: moved.stuckCents > 0 ? formatCents(moved.stuckCents) : null,
            },
            {
              label: "Pulled back after it was released: settle with the owner",
              value: moved.unrecordedCents > 0 ? formatCents(moved.unrecordedCents) : null,
            },
          ],
          note: "Their pay went down. What's still held: Stripe wouldn't pull it back yet (the guest's payment may still be settling); the daily run keeps trying and releases nothing for this boat until it's back. What was pulled back after it was released came out of the owner's Stripe balance after their bank deposit, so their balance may be negative.",
          tripId: line.tripId,
        });
      }
    }
    // Only held money can come back: pay already in their bank stays there.
    const overpaid = -line.position.unpaidCents;
    if (overpaid > 0) {
      await alertTeam({
        kind: "payout_overpaid",
        subject: "An owner was paid more than their new pay",
        heading: "Owner overpaid",
        lines: [
          { label: "Trip", value: `${line.tripRef} · ${tripDay(line)}` },
          { label: "Paid above the new pay", value: formatCents(overpaid) },
        ],
        note: `Their pay went down to ${formatCents(line.position.owedCents)}, but ${formatCents(line.position.paidCents)} has already been paid to them. The app can't pull back money that's in their bank: settle the ${formatCents(overpaid)} with the owner by hand.`,
        tripId: line.tripId,
        dedupeKey: `team:payout_overpaid:${tripBoatId}:${overpaid}`,
      });
    }
  } catch (error) {
    console.error(`[Payouts] Couldn't settle owner pay on ${tripBoatId}:`, error);
  }
}
