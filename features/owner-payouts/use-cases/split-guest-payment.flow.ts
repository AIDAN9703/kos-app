import { db } from "@/database/client";
import { alertTeam } from "@/features/messaging/alerts";
import { systemActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { tripBoatLabels } from "../queries/payouts.reads";
import { sendClaimedTransfer } from "./money-moves.flow";
import { planPaymentSplit } from "./plan-payment-split";
import { tripDay } from "./payout-rules";

const ACTOR = systemActor("owner-payouts:split");

/**
 * A guest's card payment landed (after fulfillCheckoutFlow commits): moves
 * each direct deposit owner's share of it into their Stripe account, held
 * there until a super admin releases it after the trip (rule 11.2): KOS
 * makes every payout from it to their bank. Transfers come from the
 * charge itself (source_transaction), idempotency owner-payout-<rowId>.
 * Never throws: the payment and the trip stand either way, and anything
 * missed here is made up from KOS's balance when the trip is over.
 */
export async function splitGuestPaymentFlow(paymentId: string): Promise<void> {
  try {
    const claims = await runUseCase(planPaymentSplit, { paymentId }, ACTOR);
    if (claims.length === 0) return;
    const labels = await tripBoatLabels(
      db,
      claims.map((c) => c.tripBoatId)
    );
    const failed: { label: string; value: string }[] = [];
    for (const claim of claims) {
      const label = labels.get(claim.tripBoatId);
      const sent = await sendClaimedTransfer(claim, label, ACTOR);
      if (!sent.ok) {
        failed.push({
          label: label ? `${label.tripRef} · ${tripDay(label)}` : claim.tripBoatId,
          // No amounts in a team alert (alert-figures.ts): the trip shows the share.
          value: sent.failure,
        });
      }
    }
    if (failed.length > 0) {
      await alertTeam({
        kind: "payout_split",
        subject: "An owner's share didn't move to their Stripe",
        heading: "Owner share not moved at payment",
        lines: failed,
        note: "Nothing is lost: the guest's payment and the trip are fine. The daily run makes the owner's share up from KOS's Stripe balance when the trip is over.",
        figures: "trip",
        tripId: claims[0].tripId,
        dedupeKey: `team:payout_split:${paymentId}`,
      });
    }
  } catch (error) {
    console.error(`[Payouts] Couldn't split payment ${paymentId}:`, error);
    await alertTeam({
      kind: "payout_split",
      subject: "An owner's share didn't move to their Stripe",
      heading: "Owner share not moved at payment",
      lines: [
        { label: "Payment", value: paymentId },
        { label: "Why", value: error instanceof Error ? error.message : String(error) },
      ],
      note: "Nothing is lost: the guest's payment and the trip are fine. The daily run makes the owner's share up from KOS's Stripe balance when the trip is over.",
      dedupeKey: `team:payout_split:${paymentId}`,
    }).catch(() => undefined);
  }
}
