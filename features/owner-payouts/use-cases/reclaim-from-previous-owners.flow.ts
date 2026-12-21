import { db } from "@/database/client";
import { alertTeam } from "@/features/messaging/alerts";
import { systemActor } from "@/shared/lib/auth/actor";
import { heldForPreviousOwners } from "../queries/payouts.reads";
import { reverseHeld } from "./money-moves.flow";

const ACTOR = systemActor("owner-payouts:reclaim");

/**
 * Trip boats moved to another owner (a boat swap, a sale or a correction):
 * pulls back what's held for whoever owned them before, so the current owner
 * is paid instead (from the guest's next payment, or made up at release).
 * Never throws; the daily run retries what Stripe refused.
 */
export async function reclaimFromPreviousOwnersFlow(tripBoatIds: string[]): Promise<void> {
  if (tripBoatIds.length === 0) return;
  try {
    const held = await heldForPreviousOwners(db, tripBoatIds);
    let stuck = 0;
    let unrecorded = 0;
    for (const row of held) {
      const moved = await reverseHeld(
        row.tripBoatId,
        { kind: "previous-owners" },
        "Trip moved to another owner",
        ACTOR
      );
      stuck += moved.stuckCents;
      unrecorded += moved.unrecordedCents;
    }
    if (stuck > 0 || unrecorded > 0) {
      await alertTeam({
        kind: "payout_reclaim",
        subject: "A moved trip's money is still with its old owner",
        heading: "Owner money to pull back",
        // No amounts in a team alert (alert-figures.ts): the trip shows them.
        lines: [
          { label: "Still held (tried again daily)", value: stuck > 0 ? "Yes" : null },
          {
            label: "Pulled back after it was released: settle with the owner",
            value: unrecorded > 0 ? "Yes" : null,
          },
        ],
        note: "The trip now belongs to another owner. What's still held: Stripe wouldn't pull the old owner's share back yet (the guest's payment may still be settling); the daily run keeps trying. What was pulled back after it was released came out of the old owner's Stripe balance after their bank deposit, so their balance may be negative.",
        figures: "trip",
        tripId: held[0]?.tripId,
      });
    }
  } catch (error) {
    console.error("[Payouts] Couldn't pull back previous owners' shares:", error);
  }
}
