import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { getPayment, getRefund } from "@/features/payments/queries/payments.reads";
import { assertTripAccess } from "@/features/trips/trip-access";
import type { ReserveOutcome } from "@/features/trips/trip.types";
import { localDate, teamToday, TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { MANUAL_PAYMENT_METHODS, REFUND_REASONS } from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import type { statement } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { can } from "@/shared/lib/utils/auth-utils";
import { wrongType } from "@/shared/lib/validation/common";
import * as paymentUseCases from "./use-cases";

/**
 * Money staff record and give back on the trip page (W3-2): manual payments
 * (4.5), corrections, refunds (4.6) and deciding whether a refund lowers the
 * price. Access is the trip's (assertTripAccess); the use cases check the
 * payment statements (payment:record-manual, :refund, :correct). Recording
 * and correcting a Zelle, cash or check payment open the trip to look at
 * (trip:view): Finance does them without changing trips. A refund, and
 * deciding what one does to the price, open it to change (trip:edit).
 */

type PaymentRequest = { payment: (typeof statement.payment)[number][] };

const id = z.string().guid("That id isn't valid.");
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
  /** No later than the team's today, whatever hour of it. */
  receivedAt: z.coerce
    .date({ error: wrongType("Pick the day it arrived.") })
    .refine(
      (at) => localDate(at, TEAM_TIMEZONE) <= teamToday(new Date()),
      "That day hasn't happened yet"
    ),
  reference: note(200),
  note: note(2000),
  idempotencyKey,
  /** Said yes to the use case's warnings: a bank payment still clearing, more than what's left. */
  acknowledgeWarnings: z.boolean().optional(),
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
  /** Left out, it follows from the reason (refundCreditCents). */
  creditCents: cents.min(0).optional(),
  notifyGuest: z.boolean().default(true),
  idempotencyKey,
});

const classifyRefundSchema = z.object({
  refundId: id,
  creditCents: cents.min(0),
  reason: z.enum(REFUND_REASONS),
});

/**
 * The trip opened to look at, and the payment statement this door is for
 * (the use case checks it again). Someone without it is told plainly: a
 * broker that it's the team's, the staff what every refused door says
 * (AccessDenied's own words).
 */
async function assertMoneyDoor(
  tripId: string,
  request: PaymentRequest
): Promise<{ user: SessionUser }> {
  const { user } = await assertTripAccess(tripId, "view");
  if (!can(user, request)) {
    throw user.isStaff ? new AccessDenied() : new AccessDenied("Only the KOS team can do that.");
  }
  return { user };
}

/** The trip of a payment (an unknown payment is "not found"). */
async function tripOfPayment(paymentId: string): Promise<string> {
  const payment = await getPayment(db, paymentId);
  if (!payment) throw new AccessDenied("That payment wasn't found.", 404);
  return payment.tripId;
}

/** Edit access through a payment: its trip (refunds and their review). */
async function assertPaymentAccess(paymentId: string): Promise<{ user: SessionUser }> {
  return assertTripAccess(await tripOfPayment(paymentId), "edit");
}

/** A Zelle, cash or check payment: the trip to look at, and payment:record-manual. */
export async function recordManualPayment(
  raw: unknown
): Promise<{ paymentId: string; reserve: ReserveOutcome }> {
  const input = parseOrThrow(recordManualPaymentSchema, raw);
  const { user } = await assertMoneyDoor(input.tripId, { payment: ["record-manual"] });
  return runUseCase(paymentUseCases.recordManualPayment, input, staffActor(user));
}

/** Take back a payment recorded by mistake: the trip to look at, and payment:correct. */
export async function correctPayment(raw: unknown): Promise<{ refundId: string }> {
  const input = parseOrThrow(correctPaymentSchema, raw);
  const tripId = await tripOfPayment(input.paymentId);
  const { user } = await assertMoneyDoor(tripId, { payment: ["correct"] });
  return runUseCase(paymentUseCases.correctPayment, input, staffActor(user));
}

export async function refundPayment(raw: unknown): Promise<{ refundId: string }> {
  const input = parseOrThrow(refundPaymentSchema, raw);
  const { user } = await assertPaymentAccess(input.paymentId);
  return paymentUseCases.refundPaymentFlow(input, staffActor(user));
}

export async function classifyRefund(raw: unknown): Promise<void> {
  const input = parseOrThrow(classifyRefundSchema, raw);
  const refund = await getRefund(db, input.refundId);
  if (!refund) throw new AccessDenied("That refund wasn't found.", 404);
  const { user } = await assertPaymentAccess(refund.paymentId);
  await runUseCase(paymentUseCases.classifyRefund, input, staffActor(user));
}
