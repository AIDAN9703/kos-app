import { formatInTimeZone } from "date-fns-tz";
import type Stripe from "stripe";
import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import {
  getPaymentByIntent,
  getPaymentTripContext,
  listDisputesForTrip,
} from "@/features/payments/queries/payments.reads";
import {
  cancelOpenCheckouts,
  lockPayment,
  relinkLegacyDispute,
  upsertDispute,
} from "@/features/payments/queries/payments.writes";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { termsEffectiveLabel } from "@/shared/domain/terms";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { mapDisputeStatus } from "../payment.types";
import { expireCheckoutSessionsFlow } from "./expire-checkout-sessions.flow";
import { adminTripUrl } from "@/features/trips/domain/trip-links";
import { amountLine } from "./payment-helpers";
import { DEFAULT_TIMEZONE } from "@/shared/domain/local-time";

const STATUS_WORDS = { OPEN: "open", WON: "won", LOST: "lost" } as const;

/**
 * Upserts by stripe_dispute_id (4.7), with events; after commit, the team is alerted with the
 * deadline.
 *
 * A `legacy:<payment id>` placeholder from the migration takes the real
 * dispute's id the first time Stripe tells us about it. An open dispute holds
 * the owner's waiting pay (payoutHold); a lost one is absorbed by KOS, and
 * nothing is clawed back automatically. An open one's alert carries the
 * guest's terms acceptance (when, which terms, from where): the proof the
 * team gives Stripe.
 */
export const syncDispute: UseCase<{ dispute: Stripe.Dispute }, void> = async (ctx, { dispute }) => {
  const intent =
    typeof dispute.payment_intent === "string"
      ? dispute.payment_intent
      : (dispute.payment_intent?.id ?? null);
  const found = intent ? await getPaymentByIntent(ctx.tx, intent) : null;
  if (!found) {
    console.warn(
      `[Disputes] Dispute ${dispute.id} on ${intent ?? "no intent"}, which pays for nothing we know`
    );
    return;
  }
  const trip = await lockTrip(ctx.tx, found.tripId);
  const payment = await lockPayment(ctx.tx, found.id);

  const known = await listDisputesForTrip(ctx.tx, trip.id);
  let prior = known.find((d) => d.stripeDisputeId === dispute.id) ?? null;
  if (!prior) {
    const placeholder = known.find((d) => d.stripeDisputeId === `legacy:${payment.id}`);
    if (
      placeholder &&
      (await relinkLegacyDispute(ctx.tx, { paymentId: payment.id, stripeDisputeId: dispute.id }))
    ) {
      prior = placeholder;
    }
  }

  const status = mapDisputeStatus(dispute.status);
  const dueBy = dispute.evidence_details?.due_by;
  const evidenceDueAt = dueBy ? new Date(dueBy * 1000) : null;
  const res = await upsertDispute(ctx.tx, {
    paymentId: payment.id,
    stripeDisputeId: dispute.id,
    amountCents: dispute.amount,
    status,
    reason: dispute.reason ?? null,
    evidenceDueAt,
    openedAt: new Date(dispute.created * 1000),
    closedAt: status === "OPEN" ? null : (prior?.closedAt ?? ctx.now),
  });
  if (!res.changed) return;

  const before = prior;
  const type =
    before === null
      ? status === "OPEN"
        ? EVENT_TYPES.DISPUTE_OPENED
        : EVENT_TYPES.DISPUTE_CLOSED
      : before.status === "OPEN" && status !== "OPEN"
        ? EVENT_TYPES.DISPUTE_CLOSED
        : EVENT_TYPES.DISPUTE_UPDATED;
  const amount = formatCents(dispute.amount);
  const reason = (dispute.reason ?? "unknown").replaceAll("_", " ");
  await logEvent(ctx, {
    tripId: trip.id,
    type,
    summary:
      type === EVENT_TYPES.DISPUTE_OPENED
        ? `Payment disputed by the guest's bank: ${amount} (${reason})`
        : type === EVENT_TYPES.DISPUTE_CLOSED
          ? `Dispute ${STATUS_WORDS[status]}: ${amount}${status === "LOST" ? " went back to the guest" : ""}`
          : `Dispute updated: ${amount}, ${dispute.status.replaceAll("_", " ")}`,
    before: before
      ? {
          status: before.status,
          amountCents: before.amountCents,
          evidenceDueAt: before.evidenceDueAt?.toISOString() ?? null,
        }
      : null,
    after: {
      status,
      amountCents: dispute.amount,
      evidenceDueAt: evidenceDueAt?.toISOString() ?? null,
    },
    data: {
      disputeId: res.id,
      stripeDisputeId: dispute.id,
      paymentId: payment.id,
      stripeStatus: dispute.status,
    },
  });

  // A lost (or won back) dispute changes what's paid.
  if (before?.status !== status) {
    const sessions = await cancelOpenCheckouts(ctx.tx, trip.id);
    if (sessions.length > 0) ctx.after(() => expireCheckoutSessionsFlow(sessions));
  }

  const context = await getPaymentTripContext(ctx.tx, trip.id);
  const zone = context?.timezone ?? DEFAULT_TIMEZONE;
  const due =
    status === "OPEN" && evidenceDueAt
      ? formatInTimeZone(evidenceDueAt, zone, "EEE, MMM d, yyyy h:mm a zzz")
      : null;
  const terms =
    status !== "OPEN"
      ? null
      : trip.termsAcceptedAt && trip.termsVersion
        ? [
            formatInTimeZone(trip.termsAcceptedAt, zone, "MMM d, yyyy h:mm a zzz"),
            `the terms of ${termsEffectiveLabel(trip.termsVersion)}`,
            trip.termsAcceptedIp ? `from ${trip.termsAcceptedIp}` : null,
          ]
            .filter(Boolean)
            .join(", ")
        : "Not recorded";
  ctx.after(() =>
    alertTeam({
      kind: "dispute",
      subject:
        status === "OPEN"
          ? `Payment disputed: ${context?.tripRef ?? "a trip"} · ${context?.customer.name ?? amount}`
          : `Dispute ${STATUS_WORDS[status]}: ${context?.tripRef ?? "a trip"} · ${context?.customer.name ?? amount}`,
      heading:
        status === "OPEN"
          ? "A guest's bank disputed a card payment"
          : "A payment dispute was closed",
      lines: [
        { label: "Trip", value: context?.tripRef ?? null },
        { label: "Guest", value: context?.customer.name ?? null },
        amountLine(dispute.amount),
        { label: "Reason", value: reason },
        { label: "Status", value: dispute.status.replaceAll("_", " ") },
        { label: "Evidence due", value: due },
        { label: "Terms accepted", value: terms },
      ],
      note:
        status === "OPEN"
          ? "Respond in the Stripe Dashboard (Payments → Disputes) before the deadline, or the bank decides without us. The owner's waiting pay for this trip is held meanwhile."
          : status === "LOST"
            ? "The money went back to the guest. KOS absorbs it; nothing is taken back from the owner automatically."
            : undefined,
      link: adminTripUrl(trip.id),
      tripId: trip.id,
      dedupeKey: `team:dispute:${dispute.id}:${status}`,
    })
  );
};
