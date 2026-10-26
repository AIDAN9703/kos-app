import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatCents, sumCents } from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";
import { markReleased } from "../queries/payouts.writes";
import { lockManyForPayout } from "./lock-for-payout";
import { notifyOwnerPaidFlow } from "./notify-owner-paid.flow";

/**
 * Stripe deposited an owner's held money to their bank: those rows become
 * PAID, one event per trip boat, and after commit the owner hears about it.
 * Only rows still HELD are marked, so a second run at the same time records
 * and announces nothing. `depositCents` is what the deposit carried (read
 * before it was made): when the rows marked now add up to something else (one
 * was pulled back or released in between), the gap goes into the events and
 * the team is told, since the app then shows a different amount than the
 * owner's bank got.
 */
export const recordBankRelease: UseCase<
  {
    ownerAccountId: string;
    payoutIds: string[];
    tripBoatIds: string[];
    stripePayoutId: string;
    depositCents: number;
  },
  { tripBoatId: string; cents: number }[]
> = async (ctx, input) => {
  const locked = await lockManyForPayout(ctx, input.tripBoatIds);
  const marked = await markReleased(ctx.tx, input.payoutIds, input.stripePayoutId, ctx.now);
  const recordedCents = sumCents(marked.map((m) => m.cents));
  const gapCents = marked.length > 0 ? input.depositCents - recordedCents : 0;
  for (const m of marked) {
    await logEvent(ctx, {
      tripId: locked.get(m.tripBoatId)?.tripId,
      tripBoatId: m.tripBoatId,
      ownerAccountId: input.ownerAccountId,
      type: EVENT_TYPES.PAYOUT_RELEASED,
      summary: `Owner pay released to their bank: ${formatCents(m.cents)}`,
      after: { status: "PAID", cents: m.cents },
      data: {
        stripePayoutId: input.stripePayoutId,
        amountCents: m.cents,
        payoutIds: input.payoutIds,
        ...(gapCents !== 0
          ? { depositCents: input.depositCents, recordedCents, depositGapCents: gapCents }
          : {}),
      },
    });
  }
  if (gapCents !== 0) {
    const firstTripId = locked.get(marked[0].tripBoatId)?.tripId;
    ctx.after(() =>
      alertTeam({
        kind: "payout_release_gap",
        subject: "An owner's bank deposit doesn't match what the app recorded",
        heading: "Owner deposit to check",
        lines: [
          { label: "Deposited to their bank", value: formatCents(input.depositCents) },
          { label: "Recorded as paid", value: formatCents(recordedCents) },
          { label: "Difference", value: formatCents(gapCents) },
          { label: "Stripe payout", value: input.stripePayoutId },
        ],
        note: "A held share was pulled back or released while this deposit was being made, so the owner's bank got a different amount than the app shows as paid. Check their Stripe account and settle the difference with the owner.",
        link: `/admin/people/owners/${input.ownerAccountId}`,
        tripId: firstTripId,
        dedupeKey: `team:payout_release_gap:${input.stripePayoutId}`,
      })
    );
  }
  if (marked.length > 0) {
    ctx.after(() =>
      notifyOwnerPaidFlow({
        ownerAccountId: input.ownerAccountId,
        method: "STRIPE",
        payoutIds: input.payoutIds,
        lines: marked,
      })
    );
  }
  return marked;
};
