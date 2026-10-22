import "server-only";

import { notImplemented, type RuleViolation } from "@/shared/lib/errors";
import type { TripPageVM } from "./trip-page.types";
import type { ReserveOutcome } from "./trip.types";

export async function getTripPage(_id: string): Promise<TripPageVM> {
  throw notImplemented("features/trips/trip.data.ts#getTripPage");
}

/**
 * An old /admin/bookings/[id] link (a trip, an old booking or an inquiry id) → where it lives now,
 * or null.
 */
export async function resolveLegacyAdminLink(_id: string): Promise<string | null> {
  throw notImplemented("features/trips/trip.data.ts#resolveLegacyAdminLink");
}

/** What the trip composer needs. Its view model is the W3-2 owner's to define. */
export async function getComposerData(_raw: unknown): Promise<unknown> {
  throw notImplemented("features/trips/trip.data.ts#getComposerData");
}

/** The composer's live price, without saving. Its shape is the W3-2 owner's to define. */
export async function previewPrice(_raw: unknown): Promise<unknown> {
  throw notImplemented("features/trips/trip.data.ts#previewPrice");
}

export async function createTrip(
  _raw: unknown
): Promise<{ tripId: string; number: number; warnings: RuleViolation[] }> {
  throw notImplemented("features/trips/trip.data.ts#createTrip");
}

export async function priceTrip(_raw: unknown): Promise<{
  totalCents: number;
  balanceCents: number;
  refundDueCents: number;
  warnings: RuleViolation[];
}> {
  throw notImplemented("features/trips/trip.data.ts#priceTrip");
}

export async function updateTripDetails(_raw: unknown): Promise<{ backToReserved: boolean }> {
  throw notImplemented("features/trips/trip.data.ts#updateTripDetails");
}

export async function addTripBoat(_raw: unknown): Promise<{ tripBoatId: string }> {
  throw notImplemented("features/trips/trip.data.ts#addTripBoat");
}

export async function swapTripBoat(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#swapTripBoat");
}

export async function dropTripBoat(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#dropTripBoat");
}

export async function setOwnerPay(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#setOwnerPay");
}

export async function setTripCosts(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#setTripCosts");
}

export async function setPaymentSchedule(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#setPaymentSchedule");
}

export async function sendQuote(_raw: unknown): Promise<{ holdExpiresAt: Date }> {
  throw notImplemented("features/trips/trip.data.ts#sendQuote");
}

export async function extendQuoteHold(_raw: unknown): Promise<{ expiresAt: Date }> {
  throw notImplemented("features/trips/trip.data.ts#extendQuoteHold");
}

export async function reserveWithoutPayment(_raw: unknown): Promise<ReserveOutcome> {
  throw notImplemented("features/trips/trip.data.ts#reserveWithoutPayment");
}

export async function confirmTripBoat(_raw: unknown): Promise<{ tripConfirmed: boolean }> {
  throw notImplemented("features/trips/trip.data.ts#confirmTripBoat");
}

export async function assignCaptain(_raw: unknown): Promise<{ tripConfirmed: boolean }> {
  throw notImplemented("features/trips/trip.data.ts#assignCaptain");
}

export async function setCrew(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#setCrew");
}

export async function markTripLost(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#markTripLost");
}

export async function cancelTrip(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#cancelTrip");
}

export async function reopenTrip(_id: string): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#reopenTrip");
}

export async function markNoShow(_id: string): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#markNoShow");
}

export async function setBroughtBy(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#setBroughtBy");
}

export async function addTripNote(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#addTripNote");
}

export async function logTripContact(_raw: unknown): Promise<void> {
  throw notImplemented("features/trips/trip.data.ts#logTripContact");
}
