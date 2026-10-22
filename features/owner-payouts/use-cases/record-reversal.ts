import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatCents } from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";
import { getPayoutRow, unrecordedReversalTotal } from "../queries/payouts.reads";
import { addReversal } from "../queries/payouts.writes";
import { lockForPayout } from "./lock-for-payout";

/**
 * Money came back from a held transfer. Stripe's own total for the transfer
 * (`reversedTotalCents`) is what's recorded: the row gains whatever that is
 * above what it already shows, so two reversals racing on one row are never
 * counted twice, and a repeat adds nothing. When the row isn't HELD any more
 * (released while the reversal was in flight), the row can't show it, but
 * the money really came back from the owner's Stripe balance: it's logged as
 * an unrecorded reversal (once per Stripe total) and `recorded` is false, so
 * the team settles that difference with the owner.
 */
export const recordReversal: UseCase<
  { payoutId: string; reversedTotalCents: number; why: string },
  { addedCents: number; recorded: boolean }
> = async (ctx, input) => {
  const seen = await getPayoutRow(ctx.tx, input.payoutId);
  if (!seen) return { addedCents: 0, recorded: false };
  const { trip } = await lockForPayout(ctx, seen.tripBoatId);
  const row = await getPayoutRow(ctx.tx, input.payoutId);
  if (!row) return { addedCents: 0, recorded: false };
  const total = Math.min(row.amountCents, input.reversedTotalCents);
  const links = { tripId: trip.id, tripBoatId: row.tripBoatId, ownerAccountId: row.ownerAccountId };

  if (row.status !== "HELD") {
    const logged = await unrecordedReversalTotal(ctx.tx, row.id);
    const added = total - Math.max(row.reversedCents, logged);
    if (added <= 0) return { addedCents: 0, recorded: true };
    await logEvent(ctx, {
      ...links,
      type: EVENT_TYPES.PAYOUT_REVERSED,
      summary: `Owner share pulled back after it was released: ${formatCents(added)} (${input.why}). Settle it with the owner.`,
      before: { reversedCents: row.reversedCents, status: row.status },
      after: { reversedCents: row.reversedCents, status: row.status },
      data: {
        payoutId: row.id,
        transferId: row.stripeTransferId,
        amountCents: added,
        reversedTotalCents: total,
        unrecorded: true,
        rowStatus: row.status,
        reason: input.why,
      },
    });
    return { addedCents: added, recorded: false };
  }

  const added = total - row.reversedCents;
  if (added <= 0) return { addedCents: 0, recorded: true };
  await addReversal(ctx.tx, row.id, added);
  const reversed = row.reversedCents + added;
  await logEvent(ctx, {
    ...links,
    type: EVENT_TYPES.PAYOUT_REVERSED,
    summary: `Owner share pulled back to KOS: ${formatCents(added)} (${input.why})`,
    before: { reversedCents: row.reversedCents, status: row.status },
    after: { reversedCents: reversed, status: reversed >= row.amountCents ? "REVERSED" : "HELD" },
    data: {
      payoutId: row.id,
      transferId: row.stripeTransferId,
      amountCents: added,
      reversedTotalCents: total,
      reason: input.why,
    },
  });
  return { addedCents: added, recorded: true };
};
