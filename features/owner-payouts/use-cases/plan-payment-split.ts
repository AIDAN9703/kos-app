import { getPayment } from "@/features/payments/queries/payments.reads";
import { lockTripBoats } from "@/features/trips/queries/trip-boats.writes";
import { loadPayoutHoldFacts, loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import {
  ownerSharesForPayment,
  paidCents,
  payoutHold,
  payoutPosition,
  tripTotalCents,
} from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";
import {
  getPayoutAccount,
  payoutFactsForTripBoat,
  type PayoutAccount,
} from "../queries/payouts.reads";
import { insertPendingTransferIfUncovered } from "../queries/payouts.writes";
import type { TransferClaim } from "./claim-made-up-transfer";
import { takesTransfers } from "./payout-rules";

/**
 * A guest's card payment landed: claims a PENDING transfer row per owner
 * share (rule 11.2, ARCHITECTURE 3 "Owner shares at payment"). Eligible boats
 * are those whose owner takes transfers, with owner pay set and nothing
 * holding it. Each is due round(owner pay × min(1, paid ÷ total)) less what's
 * already covered, and the shares never add up to more than this payment's
 * charge. Nothing when the payment isn't a settled Stripe charge.
 */
export const planPaymentSplit: UseCase<{ paymentId: string }, TransferClaim[]> = async (
  ctx,
  input
) => {
  const seen = await getPayment(ctx.tx, input.paymentId);
  if (!seen) return [];
  // Lock order: the trip, its trip boats; then read everything fresh.
  await lockTrip(ctx.tx, seen.tripId);
  const tripBoats = await lockTripBoats(ctx.tx, seen.tripId);
  const payment = await getPayment(ctx.tx, input.paymentId);
  if (!payment || payment.state !== "SUCCEEDED" || !payment.stripeChargeId) return [];

  const facts = (await loadTripMoneyFacts(ctx.tx, [payment.tripId])).get(payment.tripId);
  if (!facts) return [];
  const holdFacts = await loadPayoutHoldFacts(
    ctx.tx,
    tripBoats.map((tb) => tb.id)
  );

  const owners = new Map<string, PayoutAccount | null>();
  const eligible: {
    tripBoatId: string;
    ownerAccountId: string;
    destination: string;
    ownerPayCents: number;
    coveredCents: number;
  }[] = [];
  for (const tb of tripBoats) {
    if (tb.ownerPayCents === null || tb.ownerPayCents <= 0) continue;
    const hold = holdFacts.get(tb.id);
    if (!hold || payoutHold(hold) !== null) continue;
    if (!owners.has(tb.ownerAccountId)) {
      owners.set(tb.ownerAccountId, await getPayoutAccount(ctx.tx, tb.ownerAccountId));
    }
    const owner = owners.get(tb.ownerAccountId);
    if (!owner || !takesTransfers(owner)) continue;
    const position = payoutPosition({
      ownerPayCents: tb.ownerPayCents,
      currentOwnerAccountId: tb.ownerAccountId,
      rows: await payoutFactsForTripBoat(ctx.tx, tb.id),
    });
    eligible.push({
      tripBoatId: tb.id,
      ownerAccountId: tb.ownerAccountId,
      destination: owner.stripeAccountId,
      ownerPayCents: tb.ownerPayCents,
      coveredCents: position.paidCents + position.heldCents + position.pendingCents,
    });
  }
  if (eligible.length === 0) return [];

  const shares = ownerSharesForPayment({
    paymentCents: payment.amountCents,
    tripTotalCents: tripTotalCents(facts.lines),
    tripPaidCents: paidCents(facts),
    boats: eligible,
  });

  const claims: TransferClaim[] = [];
  for (const share of shares) {
    const boat = eligible.find((b) => b.tripBoatId === share.tripBoatId);
    if (!boat || share.cents <= 0) continue;
    const row = await insertPendingTransferIfUncovered(ctx.tx, {
      ownerAccountId: boat.ownerAccountId,
      tripBoatId: boat.tripBoatId,
      paymentId: payment.id,
      amountCents: share.cents,
    });
    if (!row) continue;
    claims.push({
      payoutId: row.id,
      tripBoatId: boat.tripBoatId,
      tripId: payment.tripId,
      ownerAccountId: boat.ownerAccountId,
      amountCents: share.cents,
      destination: boat.destination,
      sourceChargeId: payment.stripeChargeId,
    });
  }
  return claims;
};
