import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, UserFacingError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { approvedSnapshot, awaitsApproval, waitingWords } from "../domain/payout-approval";
import { lockOwnerPayoutAccount, setOwnerPayoutColumns } from "../queries/payouts.writes";

/**
 * A super admin approves an owner's payout details as they stand (B39): the
 * Zelle, the Stripe account and its bank. Until then nothing is released to
 * a new or changed one. Needs payout:manage; an owner or an admin can enter
 * details but never approve them. `seen` is what the super admin was shown:
 * if the Zelle or the bank changed since, nothing is approved and they look
 * again. On the owner's timeline.
 */
export const approvePayoutAccount: UseCase<
  { ownerAccountId: string; seen: { zelleContact: string | null; bankLast4: string | null } },
  void
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { payout: ["manage"] });
  const userId = actorFields(ctx.actor).actorUserId;
  if (!userId) throw new AccessDenied("Only a super admin approves payout details.", 403);
  const owner = await lockOwnerPayoutAccount(ctx.tx, input.ownerAccountId);
  if (owner.isHouse) throw new UserFacingError("KOS fleet isn't paid out.");
  if (
    (owner.zelleContact ?? null) !== input.seen.zelleContact ||
    (owner.stripeBankLast4 ?? null) !== input.seen.bankLast4
  ) {
    throw new ConflictError("Their payout details changed since you looked. Check them again.");
  }
  if (!awaitsApproval(owner)) throw new ConflictError("Nothing new to approve.");
  const approved = waitingWords(owner);
  await setOwnerPayoutColumns(ctx.tx, owner.id, {
    ...approvedSnapshot(owner),
    payoutApprovedAt: ctx.now,
    payoutApprovedByUserId: userId,
  });
  await logEvent(ctx, {
    ownerAccountId: owner.id,
    type: EVENT_TYPES.PAYOUT_ACCOUNT_APPROVED,
    summary: `Payout details approved: ${approved.join("; ")}`,
    after: approvedSnapshot(owner),
  });
};
