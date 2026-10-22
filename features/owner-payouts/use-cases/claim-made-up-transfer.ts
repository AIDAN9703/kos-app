import { loadPayoutHoldFacts } from "@/features/trips/queries/trip-money.reads";
import { payoutHold } from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";
import { getPayoutAccount } from "../queries/payouts.reads";
import { insertPendingTransferIfUncovered } from "../queries/payouts.writes";
import { lockForPayout } from "./lock-for-payout";
import { takesTransfers } from "./payout-rules";

/** A PENDING transfer row this transaction claimed: what the flow asks Stripe to send. */
export interface TransferClaim {
  payoutId: string;
  tripBoatId: string;
  tripId: string;
  ownerAccountId: string;
  amountCents: number;
  /** The owner's Stripe account. */
  destination: string;
  /** The guest's charge it's split from; null when it's made up from KOS's balance. */
  sourceChargeId: string | null;
}

/**
 * The daily run's first step for a gap: a PENDING row for a transfer from
 * KOS's balance, claimed only while the trip boat is still uncovered by that
 * much, its owner still takes transfers and nothing holds it. Null when any of
 * that changed since the run looked (another run, a payment, a decision).
 */
export const claimMadeUpTransfer: UseCase<
  { tripBoatId: string; ownerAccountId: string; amountCents: number },
  TransferClaim | null
> = async (ctx, input) => {
  const { tripBoat } = await lockForPayout(ctx, input.tripBoatId);
  if (tripBoat.ownerAccountId !== input.ownerAccountId) return null;
  const owner = await getPayoutAccount(ctx.tx, input.ownerAccountId);
  if (!owner || !takesTransfers(owner)) return null;
  // KOS's own money only goes to trips that ended after they set up direct deposit.
  if (!owner.directDepositSince || tripBoat.endsAt.getTime() < owner.directDepositSince.getTime()) {
    return null;
  }
  const facts = (await loadPayoutHoldFacts(ctx.tx, [tripBoat.id])).get(tripBoat.id);
  if (!facts || payoutHold(facts) !== null) return null;
  const row = await insertPendingTransferIfUncovered(ctx.tx, {
    ownerAccountId: owner.id,
    tripBoatId: tripBoat.id,
    paymentId: null,
    amountCents: input.amountCents,
  });
  if (!row) return null;
  return {
    payoutId: row.id,
    tripBoatId: tripBoat.id,
    tripId: tripBoat.tripId,
    ownerAccountId: owner.id,
    amountCents: input.amountCents,
    destination: owner.stripeAccountId,
    sourceChargeId: null,
  };
};
