import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatCents } from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";
import { getPayoutRow } from "../queries/payouts.reads";
import { markTransferFailed, markTransferHeld } from "../queries/payouts.writes";
import { lockForPayout } from "./lock-for-payout";

/**
 * What Stripe did with a claimed transfer: HELD in the owner's Stripe balance
 * (split from a guest payment, or made up from KOS's balance), or FAILED.
 * Only a row still PENDING changes, so a repeat records nothing twice.
 */
export const recordTransferResult: UseCase<
  { payoutId: string; result: { transferId: string } | { failure: string } },
  { changed: boolean }
> = async (ctx, input) => {
  const seen = await getPayoutRow(ctx.tx, input.payoutId);
  if (!seen) return { changed: false };
  const { trip } = await lockForPayout(ctx, seen.tripBoatId);
  const row = await getPayoutRow(ctx.tx, input.payoutId);
  if (!row || row.status !== "PENDING") return { changed: false };

  const amount = formatCents(row.amountCents);
  const links = { tripId: trip.id, tripBoatId: row.tripBoatId, ownerAccountId: row.ownerAccountId };
  if ("transferId" in input.result) {
    await markTransferHeld(ctx.tx, row.id, input.result.transferId);
    const split = row.paymentId !== null;
    await logEvent(ctx, {
      ...links,
      type: split ? EVENT_TYPES.PAYOUT_SPLIT : EVENT_TYPES.PAYOUT_MADE_UP,
      summary: split
        ? `Owner share set aside from the guest's payment: ${amount}, held until the trip is over`
        : `Owner pay made up from KOS's Stripe balance: ${amount}`,
      after: { status: "HELD", amountCents: row.amountCents },
      data: {
        payoutId: row.id,
        paymentId: row.paymentId,
        transferId: input.result.transferId,
        amountCents: row.amountCents,
      },
    });
  } else {
    await markTransferFailed(ctx.tx, row.id, input.result.failure);
    await logEvent(ctx, {
      ...links,
      type: EVENT_TYPES.PAYOUT_FAILED,
      summary: `Owner transfer of ${amount} didn't go: ${input.result.failure}`,
      after: { status: "FAILED", amountCents: row.amountCents },
      data: {
        payoutId: row.id,
        paymentId: row.paymentId,
        amountCents: row.amountCents,
        failure: input.result.failure,
      },
    });
  }
  return { changed: true };
};
