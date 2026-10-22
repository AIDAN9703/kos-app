import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields, UserFacingError } from "@/shared/lib/errors";
import { formatCents } from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";
import { findVoidOf, getPayoutRow } from "../queries/payouts.reads";
import { insertVoidRow } from "../queries/payouts.writes";
import { lockForPayout } from "./lock-for-payout";
import { methodWords } from "./payout-rules";

/**
 * Takes back a Zelle or paid-outside-the-app payout recorded by mistake, with
 * a new row: the same amount negative, PAID, pointing at it (voids_payout_id).
 * The mistaken row is never edited or deleted, so the history shows both.
 * Stripe payouts can't be voided: that money really went out. Needs
 * payout:manage.
 */
export const voidOwnerPayout: UseCase<
  { payoutId: string; reason: string },
  { voidRowId: string }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { payout: ["manage"] });
  const userId = actorFields(ctx.actor).actorUserId;
  if (!userId) throw new AccessDenied("Only staff void owner payouts.", 403);
  const reason = input.reason.trim();
  if (!reason) throw new InvalidFields({ reason: ["Say why it's being voided."] });

  const seen = await getPayoutRow(ctx.tx, input.payoutId);
  if (!seen) throw new AccessDenied("That payout isn't there.", 404);
  const { trip } = await lockForPayout(ctx, seen.tripBoatId);
  const row = await getPayoutRow(ctx.tx, input.payoutId);
  if (!row) throw new AccessDenied("That payout isn't there.", 404);
  if (row.voidsPayoutId !== null) throw new UserFacingError("That row is itself a void.");
  if (row.status !== "PAID" || (row.method !== "ZELLE" && row.method !== "OUTSIDE_APP")) {
    throw new UserFacingError(
      "Only a recorded Zelle or paid-outside-the-app payout can be voided."
    );
  }
  if (await findVoidOf(ctx.tx, row.id)) throw new ConflictError("That payout is already voided.");

  const voided = await insertVoidRow(ctx.tx, {
    voidedPayoutId: row.id,
    userId,
    reason,
    at: ctx.now,
  });
  await logEvent(ctx, {
    tripId: trip.id,
    tripBoatId: row.tripBoatId,
    ownerAccountId: row.ownerAccountId,
    type: EVENT_TYPES.PAYOUT_VOIDED,
    summary: `Owner payout voided: ${formatCents(row.amountCents)} by ${methodWords(row.method)} (${reason})`,
    before: { payoutId: row.id, amountCents: row.amountCents },
    after: { voidRowId: voided.id, amountCents: -row.amountCents },
    data: {
      payoutId: row.id,
      voidRowId: voided.id,
      amountCents: row.amountCents,
      method: row.method,
      reason,
    },
  });
  return { voidRowId: voided.id };
};
