import { logEvent } from "@/features/history/log";
import { sendMessage, type OutgoingMessage } from "@/features/messaging/send";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { ownerRecipients } from "@/features/owner-accounts/queries/owner-recipients.reads";
import { ownerCharterUrl } from "@/features/trips/owner-link";
import { ownerKeys, ownerMessages } from "@/features/trips/owner-messages";
import { getOwnerAskFacts } from "@/features/trips/queries/owner-asks.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Ctx } from "@/shared/lib/use-case";
import type { ExpiredHold } from "../queries/busy-time.writes";

/**
 * One trip.hold_expired event per trip for holds that were deleted because
 * they ran out. Returns how many trips it logged.
 *
 * Owner confirmation (PORTALS 7.5, 10.1 rows 13 and 19): a Requested trip's
 * hold that ran out while its owner never answered reads "No answer from
 * Bayview; date released". A Quoted trip's hold that ran out after the owner
 * said yes tells that owner the date is theirs again (owner.date_released,
 * email only).
 */
export async function logHoldsExpired(ctx: Ctx, holds: readonly ExpiredHold[]): Promise<number> {
  const byTrip = new Map<string, ExpiredHold[]>();
  for (const hold of holds) byTrip.set(hold.tripId, [...(byTrip.get(hold.tripId) ?? []), hold]);
  // Trip id order, one statement at a time (never Promise.all on one tx).
  for (const tripId of [...byTrip.keys()].sort()) {
    const list = byTrip.get(tripId) ?? [];
    const checkout = list.some((h) => h.kind === "CHECKOUT_HOLD");
    const facts = await getOwnerAskFacts(
      ctx.tx,
      list.map((h) => h.tripBoatId)
    );
    const unanswered = facts.filter(
      (f) =>
        f.stage === "REQUESTED" &&
        f.ownerAnswerDueAt !== null &&
        f.ownerConfirmedAt === null &&
        f.ownerDeclinedAt === null
    );
    const owners = [...new Set(unanswered.map((f) => ownerShortName(f.ownerName, f.ownerIsHouse)))];
    await logEvent(ctx, {
      tripId,
      type: EVENT_TYPES.HOLD_EXPIRED,
      summary:
        owners.length > 0
          ? `No answer from ${owners.join(" and ")}; date released`
          : checkout
            ? "The checkout hold on the dates ran out."
            : "The quote hold on the dates ran out.",
      data: {
        tripBoatIds: list.map((h) => h.tripBoatId),
        boatIds: list.map((h) => h.boatId),
        kinds: list.map((h) => h.kind),
        expiresAt: list.map((h) => h.expiresAt?.toISOString() ?? null),
        ...(owners.length > 0 ? { noAnswerFrom: owners } : {}),
      },
    });
    const messages: OutgoingMessage[] = [];
    for (const f of facts) {
      const saidYes =
        f.stage === "QUOTED" &&
        f.ownerConfirmedAt !== null &&
        f.ownerAnsweredVia !== "AUTO" &&
        !f.ownerIsHouse &&
        f.startsAt.getTime() > ctx.now.getTime();
      if (!saidYes) continue;
      messages.push(
        ...ownerMessages({
          facts: f,
          recipients: await ownerRecipients(ctx.tx, f.ownerAccountId),
          template: "owner.date_released",
          dedupeKey: ownerKeys.released(f.tripBoatId, f.ownerConfirmedAt!),
          url: ownerCharterUrl(f.tripBoatId),
          data: (charter) => ({ charter }),
          text: false,
        })
      );
    }
    if (messages.length > 0) {
      ctx.after(async () => {
        for (const m of messages) await sendMessage(m);
      });
    }
  }
  return byTrip.size;
}
