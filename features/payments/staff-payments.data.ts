import "server-only";

import type { ReserveOutcome } from "@/features/trips/trip.types";
import { notImplemented } from "@/shared/lib/errors";

export async function recordManualPayment(
  _raw: unknown
): Promise<{ paymentId: string; reserve: ReserveOutcome }> {
  throw notImplemented("features/payments/staff-payments.data.ts#recordManualPayment");
}

export async function correctPayment(_raw: unknown): Promise<{ refundId: string }> {
  throw notImplemented("features/payments/staff-payments.data.ts#correctPayment");
}

export async function refundPayment(_raw: unknown): Promise<{ refundId: string }> {
  throw notImplemented("features/payments/staff-payments.data.ts#refundPayment");
}

/**
 * For the refund dialog: how much of the payment can go back, and the suggested credit (rule 9.1).
 */
export async function getRefundSuggestion(
  _raw: unknown
): Promise<{ refundableCents: number; suggestedCreditCents: number }> {
  throw notImplemented("features/payments/staff-payments.data.ts#getRefundSuggestion");
}

export async function classifyRefund(_raw: unknown): Promise<void> {
  throw notImplemented("features/payments/staff-payments.data.ts#classifyRefund");
}
