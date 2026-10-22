import "server-only";

import type { CheckoutVerification } from "@/features/payments/use-cases/verify-checkout.flow";
import { notImplemented } from "@/shared/lib/errors";
import type { MyTripSummary, MyTripVM } from "./my-trips.types";

export async function listMyTrips(): Promise<MyTripSummary[]> {
  throw notImplemented("features/trips/my-trips.data.ts#listMyTrips");
}

export async function getMyTrip(_id: string): Promise<MyTripVM> {
  throw notImplemented("features/trips/my-trips.data.ts#getMyTrip");
}

/** An old proposal or draft link's token → the trip's id, or null. */
export async function resolveLegacyQuoteLink(_token: string): Promise<string | null> {
  throw notImplemented("features/trips/my-trips.data.ts#resolveLegacyQuoteLink");
}

/** The trip page's ?paid= return. */
export async function returnFromCheckout(
  _tripId: string,
  _sessionId: string
): Promise<CheckoutVerification> {
  throw notImplemented("features/trips/my-trips.data.ts#returnFromCheckout");
}
