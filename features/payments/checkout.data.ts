import "server-only";

import { notImplemented } from "@/shared/lib/errors";
import type { CheckoutVerification } from "./use-cases/verify-checkout.flow";

/** option is DEPOSIT, FULL or BALANCE; the door validates it. */
export async function startMyCheckout(_tripId: string, _option: unknown): Promise<{ url: string }> {
  throw notImplemented("features/payments/checkout.data.ts#startMyCheckout");
}

export async function startInstantBook(_raw: unknown): Promise<{ url: string; tripId: string }> {
  throw notImplemented("features/payments/checkout.data.ts#startInstantBook");
}

export async function requestToBook(_raw: unknown): Promise<{ tripId: string; number: number }> {
  throw notImplemented("features/payments/checkout.data.ts#requestToBook");
}

/**
 * The boat page's price for a time, with the service fee (rule 4.1). Its shape is the W3-3 owner's
 * to define.
 */
export async function quoteBoatPrice(_raw: unknown): Promise<unknown> {
  throw notImplemented("features/payments/checkout.data.ts#quoteBoatPrice");
}

/** The old /bookings/payment-success?session_id= page. */
export async function verifyLegacyCheckout(_sessionId: string): Promise<CheckoutVerification> {
  throw notImplemented("features/payments/checkout.data.ts#verifyLegacyCheckout");
}
