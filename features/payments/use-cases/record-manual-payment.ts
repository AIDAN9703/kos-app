import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import { getPaymentTripContext } from "@/features/payments/queries/payments.reads";
import {
  cancelOpenCheckouts,
  insertManualPayment,
} from "@/features/payments/queries/payments.writes";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { reserveIfPaid } from "@/features/trips/use-cases/reserve-if-paid";
import type { ReserveOutcome } from "@/features/trips/trip.types";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { ManualPaymentMethod } from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { InvalidFields, StageError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { assertCents, formatCents } from "@/shared/money";
import { expireCheckoutSessionsFlow } from "./expire-checkout-sessions.flow";
import { maybeInviteGuestFlow } from "./maybe-invite-guest.flow";
import { adminTripUrl } from "@/features/trips/domain/trip-links";
import { amountLine, methodWords } from "./payment-helpers";
import { sendReceiptFlow } from "./send-receipt.flow";

/**
 * Needs payment:record-manual (4.5). Zelle, cash, check, wire, a marketplace
 * payout or other. The idempotency key stops a double click recording twice.
 *
 * "Needed to reserve" is judged today (ctx.now), never on the received date
 * staff type in, so a backdated entry can't reserve on the deposit after the
 * due date (rule 8.1). Money on a closed trip is recorded and raised, never
 * refused.
 */
export const recordManualPayment: UseCase<
  {
    tripId: string;
    amountCents: number;
    method: ManualPaymentMethod;
    receivedAt: Date;
    reference?: string | null;
    note?: string | null;
    idempotencyKey: string;
  },
  { paymentId: string; reserve: ReserveOutcome }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { payment: ["record-manual"] });
  assertCents(input.amountCents, "amountCents");
  if (input.amountCents <= 0) {
    throw new InvalidFields({ amountCents: ["Enter an amount above $0."] });
  }
  const recordedByUserId = actorFields(ctx.actor).actorUserId;
  if (!recordedByUserId) throw new Error("recordManualPayment: needs a staff actor");

  const trip = await lockTrip(ctx.tx, input.tripId); // 1. the trip first, always
  if (trip.hiddenUntilPaid) {
    throw new StageError(trip.stage, trip.stage, "This trip is still in checkout.");
  }
  const payment = await insertManualPayment(ctx.tx, {
    tripId: trip.id,
    amountCents: input.amountCents,
    method: input.method,
    receivedAt: input.receivedAt,
    reference: input.reference ?? null,
    note: input.note ?? null,
    recordedByUserId,
    idempotencyKey: input.idempotencyKey,
    createdAt: ctx.now,
  });
  if (!payment.created) return { paymentId: payment.id, reserve: "unchanged" };

  const context = await getPaymentTripContext(ctx.tx, trip.id);
  await logEvent(ctx, {
    tripId: trip.id,
    customerId: context?.customer.id,
    type: EVENT_TYPES.PAYMENT_RECORDED,
    summary: `Payment recorded: ${formatCents(input.amountCents)} by ${methodWords(input.method)}`,
    after: {
      amountCents: input.amountCents,
      method: input.method,
      reference: input.reference ?? null,
      receivedAt: input.receivedAt.toISOString(),
    },
    data: { paymentId: payment.id },
  });

  const closed = trip.stage === "LOST" || trip.stage === "CANCELLED";
  if (closed) {
    await logEvent(ctx, {
      tripId: trip.id,
      type: EVENT_TYPES.PAYMENT_ON_CLOSED_TRIP,
      summary: `${formatCents(input.amountCents)} was recorded on a ${trip.stage === "LOST" ? "Lost" : "Cancelled"} trip`,
      data: { paymentId: payment.id, stage: trip.stage },
    });
    ctx.after(() =>
      alertTeam({
        kind: "payment_on_closed_trip",
        subject: `Payment on a closed trip: ${context?.tripRef ?? "a trip"}`,
        heading: "A payment was recorded on a trip that is closed",
        lines: [
          { label: "Trip", value: context?.tripRef ?? null },
          { label: "Guest", value: context?.customer.name ?? null },
          amountLine(input.amountCents),
        ],
        note: "Decide on the trip page whether to reopen the trip or give the money back.",
        link: adminTripUrl(trip.id),
        tripId: trip.id,
        dedupeKey: `team:payment_on_closed_trip:${payment.id}`,
      })
    );
  }

  const reserve = await reserveIfPaid(ctx, { tripId: trip.id, via: "manual_payment" }); // same ctx: same transaction
  const sessions = await cancelOpenCheckouts(ctx.tx, trip.id); // the amount owed changed
  if (sessions.length > 0) ctx.after(() => expireCheckoutSessionsFlow(sessions)); // Stripe after COMMIT
  // A marketplace payout isn't the guest paying KOS: no receipt, and no account needed (risk 29).
  if (input.method !== "MARKETPLACE") {
    ctx.after(() => sendReceiptFlow({ paymentId: payment.id }));
    ctx.after(() => maybeInviteGuestFlow({ tripId: trip.id })); // rule 2.2
  }
  return { paymentId: payment.id, reserve };
};
