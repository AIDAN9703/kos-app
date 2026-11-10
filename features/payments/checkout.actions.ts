"use server";

import { revalidatePath } from "next/cache";

import type { BoatQuote } from "@/features/trips/my-trips.types";
import { RuleError } from "@/shared/lib/errors";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as checkout from "./checkout.data";

/**
 * The guest's booking and paying actions. Thin wrappers over
 * checkout.data.ts: an error the guest can act on keeps its message, and an
 * account whose email isn't verified yet says so (needsEmailVerification), so
 * the page can ask for the emailed code and try again.
 */

export type CheckoutActionResult<T> = ActionResponse<T> & { needsEmailVerification?: boolean };

function failed(error: unknown, fallback: string): CheckoutActionResult<never> {
  const needsEmailVerification =
    error instanceof RuleError &&
    error.violations.some((v) => v.code === checkout.EMAIL_NOT_VERIFIED);
  return {
    ...actionError(error, fallback),
    ...(needsEmailVerification ? { needsEmailVerification } : {}),
  };
}

/** Pay for one of the guest's trips (`agreed`: the terms tick, when shown): returns Stripe's checkout page. */
export async function startMyCheckoutAction(
  tripId: string,
  option: unknown,
  agreed?: boolean
): Promise<CheckoutActionResult<{ url: string }>> {
  try {
    return { success: true, data: await checkout.startMyCheckout(tripId, option, agreed) };
  } catch (error) {
    return failed(error, "We couldn't open checkout. Please try again, or contact us.");
  }
}

/** Instant Book: returns Stripe's checkout page and the trip it's for. */
export async function startInstantBookAction(
  raw: unknown
): Promise<CheckoutActionResult<{ url: string; tripId: string }>> {
  try {
    return { success: true, data: await checkout.startInstantBook(raw) };
  } catch (error) {
    return failed(error, "We couldn't start your booking. Please try again.");
  }
}

/** Request to book: the trip it made. */
export async function requestToBookAction(
  raw: unknown
): Promise<CheckoutActionResult<{ tripId: string; number: number }>> {
  try {
    const made = await checkout.requestToBook(raw);
    revalidatePath("/profile", "layout");
    return {
      success: true,
      data: made,
      message: "Request sent. We'll check with the owner and send you the link to pay.",
    };
  } catch (error) {
    return failed(error, "We couldn't send your request. Please try again.");
  }
}

/** The boat's price for a time, with add-ons (the booking page's live total). */
export async function quoteBoatPriceAction(raw: unknown): Promise<ActionResponse<BoatQuote>> {
  try {
    return { success: true, data: await checkout.quoteBoatPrice(raw) };
  } catch (error) {
    return actionError(error, "We couldn't price that. Please try again.");
  }
}
