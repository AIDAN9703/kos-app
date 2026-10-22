import type { UseCase } from "@/shared/lib/use-case";
import { heldRowsForReversal, payoutLines } from "../queries/payouts.reads";
import { lockForPayout } from "./lock-for-payout";
import { awaitsDecision } from "./payout-rules";

/** Which held money on a trip boat isn't owed any more. */
export type ReversalTarget =
  /** The current owner's money held above their pay (it went down). */
  | { kind: "above-pay"; ownerAccountId: string }
  /** Everything held for owners who don't own the trip boat any more. */
  | { kind: "previous-owners" };

/** One pull-back to ask Stripe for: `cents` from this row, keyed on what it shows reversed so far. */
export interface ReversalStep {
  payoutId: string;
  transferId: string;
  reversedSoFar: number;
  cents: number;
}

/**
 * The next pull-back on one trip boat, worked out under its lock from the
 * rows and the position as they stand now, never from what a flow read
 * earlier. Two flows that start from the same recorded state get the same
 * step, so they share an idempotency key and Stripe moves the money once.
 * `leftCents` is everything still to come back; `step` takes it from the
 * newest held row Stripe hasn't refused in this pass (`skip`), and is null
 * when there's nothing left to try. Nothing comes back for the current owner
 * while their pay waits for a decision, or once the trip boat has moved to
 * another owner (the reclaim takes it from there).
 */
export const nextReversal: UseCase<
  { tripBoatId: string; target: ReversalTarget; skip: string[] },
  { leftCents: number; step: ReversalStep | null }
> = async (ctx, input) => {
  const none = { leftCents: 0, step: null };
  const { tripBoat } = await lockForPayout(ctx, input.tripBoatId);

  let leftCents: number;
  let rows: Awaited<ReturnType<typeof heldRowsForReversal>>;
  if (input.target.kind === "above-pay") {
    if (tripBoat.ownerAccountId !== input.target.ownerAccountId) return none;
    const [line] = await payoutLines(ctx.tx, { tripBoatIds: [tripBoat.id] }, ctx.now);
    if (!line || awaitsDecision(line.hold)) return none;
    leftCents = Math.max(0, Math.min(line.position.heldCents, -line.position.uncoveredCents));
    rows = await heldRowsForReversal(ctx.tx, tripBoat.id, {
      ownerAccountId: tripBoat.ownerAccountId,
    });
  } else {
    rows = await heldRowsForReversal(ctx.tx, tripBoat.id, {
      exceptOwnerAccountId: tripBoat.ownerAccountId,
    });
    leftCents = rows.reduce((n, r) => n + r.amountCents - r.reversedCents, 0);
  }
  if (leftCents <= 0) return none;

  const skip = new Set(input.skip);
  const row = rows.find((r) => !skip.has(r.id));
  if (!row) return { leftCents, step: null };
  return {
    leftCents,
    step: {
      payoutId: row.id,
      transferId: row.transferId,
      reversedSoFar: row.reversedCents,
      cents: Math.min(row.amountCents - row.reversedCents, leftCents),
    },
  };
};
