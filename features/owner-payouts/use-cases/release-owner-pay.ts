import { logEvent } from "@/features/history/log";
import { updateTripBoat } from "@/features/trips/queries/trip-boats.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, UserFacingError } from "@/shared/lib/errors";
import { formatCents } from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";
import { bankApproval } from "../domain/payout-approval";
import { toReleaseCents } from "../domain/release";
import { getPayoutAccount, payoutLines } from "../queries/payouts.reads";
import { lockForPayout } from "./lock-for-payout";
import { holdReason } from "./payout-rules";

/**
 * A super admin releases one trip boat's owner pay (B37): the next daily run
 * sends it to the owner's bank. Needs payout:manage. Only for direct deposit,
 * or what's already held in the owner's Stripe balance on a Zelle trip
 * (bankPartCents), once the trip is over, with nothing holding the pay, some
 * of it still to pay, and the owner's bank approved (B39). Checked under the
 * trip boat lock; releasing pay that's already released changes nothing, so
 * a double click records one release.
 */
export const releaseOwnerPay: UseCase<{ tripBoatId: string }, { releasedAt: Date }> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { payout: ["manage"] });
  const userId = actorFields(ctx.actor).actorUserId;
  if (!userId) throw new AccessDenied("Only staff release owner pay.", 403);

  const { trip, tripBoat } = await lockForPayout(ctx, input.tripBoatId);
  const [line] = await payoutLines(ctx.tx, { tripBoatIds: [tripBoat.id] }, ctx.now);
  if (!line || line.isHouse) throw new UserFacingError("KOS fleet boats have no owner to pay.");
  if (line.releasedAt) return { releasedAt: line.releasedAt };
  if (line.position.owedCents <= 0)
    throw new UserFacingError("Set the owner's pay on the trip first.");
  if (line.hold) throw new UserFacingError(holdReason(line), 409);
  if (!line.payable) throw new UserFacingError("Owner pay is released once the trip is over.");
  const owner = await getPayoutAccount(ctx.tx, tripBoat.ownerAccountId);
  const name = owner?.name ?? "The owner";
  if (!line.autoPaid && line.position.heldCents <= 0) {
    throw new UserFacingError(
      `${name} isn't paid by direct deposit for this trip: send it by Zelle, then Mark sent.`
    );
  }
  const cents = toReleaseCents(line);
  if (cents <= 0) throw new ConflictError("This boat's owner pay is already paid.");
  if (owner && bankApproval(owner) === null) {
    throw new UserFacingError(
      `Stripe can't pay out to ${name} right now: ask them to open their Stripe dashboard (Earnings → Stripe dashboard).`
    );
  }
  if (!line.bankApproved) {
    throw new UserFacingError(
      `Approve ${name}'s bank first: it's new or changed since it was approved.`
    );
  }

  await updateTripBoat(ctx.tx, tripBoat.id, {
    ownerPayReleasedAt: ctx.now,
    ownerPayReleasedByUserId: userId,
  });
  await logEvent(ctx, {
    tripId: trip.id,
    tripBoatId: tripBoat.id,
    ownerAccountId: tripBoat.ownerAccountId,
    type: EVENT_TYPES.PAY_RELEASED,
    summary: `Owner pay released: ${formatCents(cents)} to ${name} by direct deposit`,
    data: { amountCents: cents },
  });
  return { releasedAt: ctx.now };
};
