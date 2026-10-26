import type Stripe from "stripe";
import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatCents } from "@/shared/money";
import type { UseCase } from "@/shared/lib/use-case";
import { findOwnerByStripeAccount, rowsForStripePayout } from "../queries/payouts.reads";
import { putBackHeld } from "../queries/payouts.writes";
import { lockManyForPayout } from "./lock-for-payout";

/**
 * payout.failed: Stripe couldn't move an owner's money on to their bank, and
 * it's back in their Stripe balance. Its rows go from PAID back to HELD, so
 * the next daily run deposits them again (Stripe doesn't retry a manual
 * payout). One event per trip boat; the team is alerted once per payout.
 */
export const handleBankPayoutFailed: UseCase<
  { stripeAccountId: string; payout: Stripe.Payout },
  void
> = async (ctx, input) => {
  const owner = await findOwnerByStripeAccount(ctx.tx, input.stripeAccountId);
  const rows = (await rowsForStripePayout(ctx.tx, input.payout.id)).filter(
    (r) => r.status === "PAID"
  );
  if (!owner && rows.length === 0) {
    console.warn(
      `[Connect] payout ${input.payout.id} on ${input.stripeAccountId} isn't an owner payout; ignored`
    );
    return;
  }

  if (rows.length > 0) {
    await lockManyForPayout(
      ctx,
      rows.map((r) => r.tripBoatId)
    );
    const putBack = new Set(await putBackHeld(ctx.tx, input.payout.id));
    const perTripBoat = new Map<
      string,
      { tripId: string; ownerAccountId: string; cents: number }
    >();
    for (const r of rows.filter((row) => putBack.has(row.id))) {
      const entry = perTripBoat.get(r.tripBoatId) ?? {
        tripId: r.tripId,
        ownerAccountId: r.ownerAccountId,
        cents: 0,
      };
      entry.cents += r.netCents;
      perTripBoat.set(r.tripBoatId, entry);
    }
    for (const [tripBoatId, e] of perTripBoat) {
      await logEvent(ctx, {
        tripId: e.tripId,
        tripBoatId,
        ownerAccountId: e.ownerAccountId,
        type: EVENT_TYPES.PAYOUT_FAILED,
        summary: `The bank deposit of ${formatCents(e.cents)} failed; it's back in the owner's Stripe balance`,
        before: { status: "PAID" },
        after: { status: "HELD" },
        data: {
          stripePayoutId: input.payout.id,
          amountCents: e.cents,
          failureCode: input.payout.failure_code ?? null,
          failureMessage: input.payout.failure_message ?? null,
        },
      });
    }
  }

  const payout = input.payout;
  ctx.after(() =>
    alertTeam({
      kind: "bank_payout_failed",
      subject: `Stripe couldn't deposit an owner's payout${owner ? `: ${owner.name}` : ""}`,
      heading: "An owner's bank deposit failed",
      lines: [
        { label: "Owner", value: owner?.name ?? input.stripeAccountId },
        {
          label: "Amount",
          value:
            payout.currency === "usd"
              ? formatCents(payout.amount)
              : `${payout.amount} ${payout.currency}`,
        },
        { label: "Why", value: payout.failure_message ?? payout.failure_code ?? null },
      ],
      note: "The money is back in their Stripe balance, and their earnings show it as not paid yet. Ask them to check their bank details in their Stripe dashboard (Earnings → Stripe dashboard); the daily run deposits it again after that.",
      link: owner ? `/admin/people/owners/${owner.id}` : undefined,
      dedupeKey: `team:bank_payout_failed:${payout.id}`,
    })
  );
};
