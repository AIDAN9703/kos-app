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
 *
 * A booking refused for its price or its code comes back with the price as it
 * is now (`quote`): nothing was booked, and the page shows it and asks the
 * guest to press again.
 */

export type CheckoutActionResult<T> = ActionResponse<T> & {
  needsEmailVerification?: boolean;
  quote?: BoatQuote;
};

function failed(error: unknown, fallback: string): CheckoutActionResult<never> {
  const needsEmailVerification =
    error instanceof RuleError &&
    error.violations.some((v) => v.code === checkout.EMAIL_NOT_VERIFIED);
  return {
    ...actionError(error, fallback),
    ...(needsEmailVerification ? { needsEmailVerification } : {}),
  };
}

/** As `failed`, for a booking: with the new price when that's what stopped it. */
async function bookingFailed(
  raw: unknown,
  error: unknown,
  fallback: string
): Promise<CheckoutActionResult<never>> {
  const again = await checkout.requoteBooking(raw, error);
  if (!again) return failed(error, fallback);
  return { success: false, error: again.message, quote: again.quote };
}

/**
 * Pay for one of the guest's trips (`shownCents`: the amount on the button; `agreed`: the terms
 * tick, when shown): returns Stripe's checkout page. When the price changed, or their code came
 * off, nothing was charged and the page shows the new one.
 */
export async function startMyCheckoutAction(
  tripId: string,
  option: unknown,
  shownCents: number,
  agreed?: boolean
): Promise<CheckoutActionResult<{ url: string }>> {
  try {
    const data = await checkout.startMyCheckout(tripId, option, shownCents, agreed);
    return { success: true, data };
  } catch (error) {
    if (checkout.priceRefusal(error)) revalidatePath("/profile", "layout");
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
    return bookingFailed(raw, error, "We couldn't start your booking. Please try again.");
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
    return bookingFailed(raw, error, "We couldn't send your request. Please try again.");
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
