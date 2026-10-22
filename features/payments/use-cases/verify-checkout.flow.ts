import { db } from "@/database/client";
import { getPayment } from "@/features/payments/queries/payments.reads";
import type { Receipt } from "@/shared/money";
import { fulfillCheckoutFlow } from "./fulfill-checkout.flow";
import { loadPaymentReceipt } from "./send-receipt.flow";

/** Where a returning guest's checkout stands, for the trip page's ?paid= return. */
export interface CheckoutVerification {
  state: "paid" | "clearing" | "open" | "cancelled" | "unknown";
  tripId: string | null;
  receipt: Receipt | null;
}

/**
 * Fulfills the session if it's paid (the same path as the webhook), then reports where it stands.
 * Reloading the page records nothing twice. The door checks the trip is the
 * guest's (tripId) before showing any of it.
 */
export async function verifyCheckoutFlow(sessionId: string): Promise<CheckoutVerification> {
  const outcome = await fulfillCheckoutFlow(sessionId, "return");
  switch (outcome.kind) {
    case "unknown_session":
      return { state: "unknown", tripId: null, receipt: null };
    case "open":
      return { state: "open", tripId: outcome.tripId, receipt: null };
    case "expired":
      return { state: "cancelled", tripId: outcome.tripId, receipt: null };
    case "failed":
      return { state: "cancelled", tripId: outcome.tripId, receipt: null };
    case "already":
    case "recorded": {
      const payment = await getPayment(db, outcome.paymentId);
      if (payment?.state === "SUCCEEDED") {
        return {
          state: "paid",
          tripId: outcome.tripId,
          receipt: await loadPaymentReceipt(payment.id, new Date()),
        };
      }
      if (payment?.state === "PROCESSING") {
        return { state: "clearing", tripId: outcome.tripId, receipt: null };
      }
      return { state: "cancelled", tripId: outcome.tripId, receipt: null };
    }
  }
}
