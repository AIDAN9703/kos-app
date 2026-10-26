"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { TripActionResult } from "@/features/trips/trip-page.types";
import type { ReserveOutcome } from "@/features/trips/trip.types";
import { RuleError } from "@/shared/lib/errors";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as staffPaymentsDoor from "./staff-payments.data";

/**
 * The trip page's money actions: thin wrappers over staff-payments.data.ts,
 * which checks access and validates. Each takes the trip the page is on, to
 * refresh it.
 */

function failure(error: unknown, fallback: string): TripActionResult<never> {
  // A redirect or notFound from below is navigation, not a failure.
  unstable_rethrow(error);
  if (error instanceof RuleError) {
    const soft = error.violations.length > 0 && error.violations.every((v) => !v.hard);
    return soft
      ? { success: false, error: error.message, warnings: error.violations }
      : { success: false, error: error.message };
  }
  const r = actionError(error, fallback);
  return { success: false, error: r.error ?? fallback, fieldErrors: r.fieldErrors };
}

function revalidateTrip(tripId: string) {
  revalidatePath(`/admin/trips/${tripId}`);
  revalidatePath(`/brokers/trips/${tripId}`);
  revalidatePath("/admin/trips");
  revalidatePath("/brokers");
}

async function run<T>(
  tripId: string,
  work: () => Promise<T>,
  o: { fallback: string; message?: string | ((data: T) => string) }
): Promise<TripActionResult<T>> {
  try {
    const data = await work();
    revalidateTrip(tripId);
    return {
      success: true,
      data,
      message: typeof o.message === "function" ? o.message(data) : o.message,
    };
  } catch (error) {
    return failure(error, o.fallback);
  }
}

const RESERVE_WORDS: Record<ReserveOutcome, string> = {
  reserved: "Payment recorded. The trip is reserved.",
  confirmed:
    "Payment recorded. Every boat had its owner's OK and a captain, so the trip is confirmed.",
  unchanged: "Payment recorded.",
  slot_taken: "Payment recorded, but the dates were taken: move the trip or refund it.",
  not_enough: "Payment recorded. It isn't enough to reserve the trip yet.",
  not_open: "Payment recorded.",
};

export async function recordManualPaymentAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<{ paymentId: string; reserve: ReserveOutcome }>> {
  return run(tripId, () => staffPaymentsDoor.recordManualPayment(raw), {
    fallback: "Couldn't record the payment.",
    message: (r) => RESERVE_WORDS[r.reserve],
  });
}

export async function correctPaymentAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<{ refundId: string }>> {
  return run(tripId, () => staffPaymentsDoor.correctPayment(raw), {
    fallback: "Couldn't correct the payment.",
    message: "Payment corrected: it no longer counts as received.",
  });
}

export async function refundPaymentAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<{ refundId: string }>> {
  return run(tripId, () => staffPaymentsDoor.refundPayment(raw), {
    fallback: "Couldn't make the refund.",
    message: "Refund made.",
  });
}

export async function getRefundSuggestionAction(
  raw: unknown
): Promise<TripActionResult<{ refundableCents: number; suggestedCreditCents: number }>> {
  try {
    return { success: true, data: await staffPaymentsDoor.getRefundSuggestion(raw) };
  } catch (error) {
    return failure(error, "Couldn't work out the refund.");
  }
}

export async function classifyRefundAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<void>> {
  return run(tripId, () => staffPaymentsDoor.classifyRefund(raw), {
    fallback: "Couldn't save the decision.",
    message: "Saved.",
  });
}
