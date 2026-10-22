import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields, UserFacingError } from "@/shared/lib/errors";
import { formatCents } from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";
import { findRepeatedRecordedPayout, payoutLines } from "../queries/payouts.reads";
import { insertRecordedPayout } from "../queries/payouts.writes";
import { lockForPayout } from "./lock-for-payout";
import { holdReason, methodWords } from "./payout-rules";
import { notifyOwnerPaidFlow } from "./notify-owner-paid.flow";

/** The same payout recorded again by the same person within this long is the same request sent twice. */
const REPEAT_WINDOW_MS = 10 * 60 * 1000;

/**
 * Staff record owner pay sent outside Stripe: a Zelle they made, or a payout
 * made before the app tracked them (OUTSIDE_APP). Needs payout:manage. Only
 * for a trip that's over, with nothing holding its pay, and never more than
 * is left uncovered. Both are checked under the trip boat lock, along with
 * the same payout (amount, method, date, reference) recorded by the same
 * person in the last few minutes, so a double click or a retried action
 * records it once. The owner is emailed when `notifyOwner`.
 */
export const recordOwnerPayout: UseCase<
  {
    tripBoatId: string;
    amountCents: number;
    method: "ZELLE" | "OUTSIDE_APP";
    paidOn: Date;
    reference?: string | null;
    notifyOwner: boolean;
  },
  { payoutId: string }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { payout: ["manage"] });
  const userId = actorFields(ctx.actor).actorUserId;
  if (!userId) throw new AccessDenied("Only staff record owner payouts.", 403);
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new InvalidFields({ amountCents: ["Enter an amount above $0."] });
  }

  const { trip, tripBoat } = await lockForPayout(ctx, input.tripBoatId);
  const reference = input.reference?.trim() || null;
  const repeat = await findRepeatedRecordedPayout(ctx.tx, {
    tripBoatId: tripBoat.id,
    amountCents: input.amountCents,
    method: input.method,
    paidAt: input.paidOn,
    reference,
    userId,
    since: new Date(ctx.now.getTime() - REPEAT_WINDOW_MS),
  });
  if (repeat) {
    throw new ConflictError("This payout was just recorded. Refresh the page to see it.");
  }
  const [line] = await payoutLines(ctx.tx, { tripBoatIds: [tripBoat.id] }, ctx.now);
  if (!line || line.isHouse) {
    throw new UserFacingError("KOS Yachts' own boats have no owner to pay.");
  }
  if (line.position.owedCents <= 0) {
    throw new UserFacingError("Set the owner's pay on the trip first.");
  }
  if (line.hold) throw new UserFacingError(holdReason(line), 409);
  if (!line.payable) throw new UserFacingError("Owners are paid once the trip is over.");
  const left = line.position.uncoveredCents;
  if (left <= 0) throw new ConflictError("This boat's owner pay is already paid (or on its way).");
  if (input.amountCents > left) {
    throw new UserFacingError(`That's more than is left to pay (${formatCents(left)}).`);
  }

  const { id } = await insertRecordedPayout(ctx.tx, {
    ownerAccountId: tripBoat.ownerAccountId,
    tripBoatId: tripBoat.id,
    amountCents: input.amountCents,
    method: input.method,
    reference,
    paidAt: input.paidOn,
    userId,
  });
  await logEvent(ctx, {
    tripId: trip.id,
    tripBoatId: tripBoat.id,
    ownerAccountId: tripBoat.ownerAccountId,
    type: EVENT_TYPES.PAYOUT_RECORDED,
    summary: `Owner payout recorded: ${formatCents(input.amountCents)} by ${methodWords(input.method)}`,
    before: { paidCents: line.position.paidCents },
    after: { paidCents: line.position.paidCents + input.amountCents },
    data: {
      payoutId: id,
      amountCents: input.amountCents,
      method: input.method,
      reference,
      paidOn: input.paidOn.toISOString(),
    },
  });
  if (input.notifyOwner) {
    ctx.after(() =>
      notifyOwnerPaidFlow({
        ownerAccountId: tripBoat.ownerAccountId,
        method: input.method,
        payoutIds: [id],
        lines: [{ tripBoatId: tripBoat.id, cents: input.amountCents }],
      })
    );
  }
  return { payoutId: id };
};
