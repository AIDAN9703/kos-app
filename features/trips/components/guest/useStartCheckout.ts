"use client";

import { useState } from "react";
import { startMyCheckoutAction } from "@/features/payments/checkout.actions";
import type { CheckoutOption } from "@/shared/domain/values";

/**
 * Opens Stripe's checkout for the guest's own trip: the price card's Pay
 * (PayTripPanel) and the phone bar's Pay now. On success the browser goes
 * to Stripe; otherwise it says why, and an email that isn't verified asks
 * for its code first (rule 2.2). `shownCents` is the amount on the button:
 * another price than that is never charged. `agreed` is the terms tick, on a
 * trip whose guest hasn't agreed yet (termsNeeded).
 */
export function useStartCheckout(tripId: string, emailVerified: boolean) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsVerify, setNeedsVerify] = useState(!emailVerified);

  const start = async (option: CheckoutOption, shownCents: number, agreed?: boolean) => {
    setBusy(true);
    setError(null);
    const result = await startMyCheckoutAction(tripId, option, shownCents, agreed);
    if (result.success && result.data) {
      window.location.href = result.data.url;
      return;
    }
    setBusy(false);
    if (result.needsEmailVerification) setNeedsVerify(true);
    setError(result.error ?? "We couldn't open checkout.");
  };

  return { start, busy, error, needsVerify, verified: () => setNeedsVerify(false) };
}
