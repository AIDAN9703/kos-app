import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Ctx } from "@/shared/lib/use-case";
import {
  payoutDetailChanges,
  payoutDetailsSummary,
  type PayoutDetails,
} from "../domain/payout-details";
import { notifyPayoutDetailsChangedFlow } from "./notify-payout-details-changed.flow";

/**
 * After an owner's Zelle contact or payout method was saved (saveZelle,
 * choosePayoutMethod), in the same transaction: the change on the owner's
 * timeline, with the details before and after and who saved them (rule
 * 13.1). A change an Owner made from the portal also alerts the team after
 * commit (notifyPayoutDetailsChangedFlow), since staff send the next Zelle
 * payout to whatever contact is saved; a staff edit is only logged. Nothing
 * about payouts is held. True when something changed.
 */
export async function recordPayoutDetailsChange(
  ctx: Ctx,
  i: { ownerAccountId: string; before: PayoutDetails; after: PayoutDetails }
): Promise<boolean> {
  const changes = payoutDetailChanges(i.before, i.after);
  if (changes.length === 0) return false;
  const eventId = await logEvent(ctx, {
    ownerAccountId: i.ownerAccountId,
    type: EVENT_TYPES.PAYOUT_DETAILS_CHANGED,
    summary: payoutDetailsSummary(i.before, i.after),
    before: i.before,
    after: i.after,
  });
  if (ctx.actor.kind === "OWNER") {
    const notice = {
      ownerAccountId: i.ownerAccountId,
      eventId,
      changes,
      userId: ctx.actor.userId,
      at: ctx.now,
    };
    ctx.after(() => notifyPayoutDetailsChangedFlow(notice));
  }
  return true;
}
