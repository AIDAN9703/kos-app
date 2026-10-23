import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { getPayment, getRefund } from "@/features/payments/queries/payments.reads";
import { assertTripAccess } from "@/features/trips/trip-access";
import { loadOneTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import type { ReserveOutcome } from "@/features/trips/trip.types";
import { MANUAL_PAYMENT_METHODS, REFUND_REASONS } from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
  paidCents,
  refundableCents,
  suggestRefundCreditCents,
  tripTotalCents,
} from "@/shared/money";
import * as paymentUseCases from "./use-cases";

/**
 * Money staff record and give back on the trip page (W3-2): manual payments
 * (4.5), corrections, refunds (4.6) and deciding whether a refund lowers the
 * price. Access is the trip's (assertTripAccess); the use cases check the
 * payment statements (payment:record-manual, :refund, :correct).
 */

const id = z.string().uuid("That id isn't valid.");
const cents = z.number().int("Whole cents only.").max(100_000_000_000);
/** A form's one-time key: a double click sends the same key and records once. */
const idempotencyKey = z.string().trim().min(8).max(100);
const note = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const recordManualPaymentSchema = z.object({
  tripId: id,
  amountCents: cents.min(1, "Enter an amount above $0."),
  method: z.enum(MANUAL_PAYMENT_METHODS),
  receivedAt: z.coerce.date({ invalid_type_error: "Pick the day it arrived." }),
  reference: note(200),
  note: note(2000),
  idempotencyKey,
});

const correctPaymentSchema = z.object({
  paymentId: id,
  reason: z.string().trim().min(1, "Say what was wrong.").max(1000),
  idempotencyKey,
});

const refundPaymentSchema = z.object({
  paymentId: id,
  amountCents: cents.min(1, "Enter an amount above $0."),
  reason: z.enum(REFUND_REASONS),
  note: note(2000),
  creditCents: cents.min(0),
  notifyGuest: z.boolean().default(true),
  idempotencyKey,
});

const refundSuggestionSchema = z.object({
  paymentId: id,
  /** The refund being considered; left out, the whole refundable amount. */
  amountCents: cents.min(0).optional(),
});

const classifyRefundSchema = z.object({
  refundId: id,
  creditCents: cents.min(0),
  reason: z.enum(REFUND_REASONS),
});

/** Access through a payment: its trip (an unknown payment is "not found"). */
async function assertPaymentAccess(
  paymentId: string,
  action: Parameters<typeof assertTripAccess>[1]
): Promise<{ user: SessionUser; tripId: string }> {
  const payment = await getPayment(db, paymentId);
  if (!payment) throw new AccessDenied("That payment wasn't found.", 404);
  const { user } = await assertTripAccess(payment.tripId, action);
  return { user, tripId: payment.tripId };
}

export async function recordManualPayment(
  raw: unknown
): Promise<{ paymentId: string; reserve: ReserveOutcome }> {
  const input = parseOrThrow(recordManualPaymentSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "edit");
  return runUseCase(paymentUseCases.recordManualPayment, input, staffActor(user));
}

export async function correctPayment(raw: unknown): Promise<{ refundId: string }> {
  const input = parseOrThrow(correctPaymentSchema, raw);
  const { user } = await assertPaymentAccess(input.paymentId, "edit");
  return runUseCase(paymentUseCases.correctPayment, input, staffActor(user));
}

export async function refundPayment(raw: unknown): Promise<{ refundId: string }> {
  const input = parseOrThrow(refundPaymentSchema, raw);
  const { user } = await assertPaymentAccess(input.paymentId, "edit");
  return paymentUseCases.refundPaymentFlow(input, staffActor(user));
}

/**
 * For the refund dialog: how much of the payment can go back, and the
 * suggested credit (rule 9.1): giving back money paid twice lowers nothing,
 * so only the part of the refund that isn't overpayment lowers the price.
 */
export async function getRefundSuggestion(
  raw: unknown
): Promise<{ refundableCents: number; suggestedCreditCents: number }> {
  const input = parseOrThrow(refundSuggestionSchema, raw);
  const { tripId } = await assertPaymentAccess(input.paymentId, "view");
  const facts = await loadOneTripMoneyFacts(db, tripId);
  if (!facts) throw new AccessDenied("That trip doesn't exist.", 404);
  const refundable = refundableCents(input.paymentId, facts);
  const refund = Math.min(input.amountCents ?? refundable, refundable);
  return {
    refundableCents: refundable,
    suggestedCreditCents: suggestRefundCreditCents({
      refundCents: Math.max(0, refund),
      paidBeforeCents: paidCents(facts),
      totalBeforeCents: tripTotalCents(facts.lines),
    }),
  };
}

export async function classifyRefund(raw: unknown): Promise<void> {
  const input = parseOrThrow(classifyRefundSchema, raw);
  const refund = await getRefund(db, input.refundId);
  if (!refund) throw new AccessDenied("That refund wasn't found.", 404);
  const { user } = await assertPaymentAccess(refund.paymentId, "edit");
  await runUseCase(paymentUseCases.classifyRefund, input, staffActor(user));
}
