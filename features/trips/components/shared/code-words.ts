import { dealWords } from "@/features/offers/domain/offer-rules";
import type { OfferTerms } from "@/features/offers/offer.types";
import type { OfferOpenTo } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import type { Cents } from "@/shared/money/types";

/**
 * What the Code box tells staff, in the composer and the price editor, about a code that works.
 * Why one doesn't is staffProblemWords (features/offers/domain/offer-rules).
 */

/**
 * Beside a code that works: who it was checked for, what it takes off once there's a price, and
 * who the offer is for when that isn't anyone.
 */
export function codeWorksWords(
  guest: string,
  savesCents: Cents,
  openTo: OfferOpenTo | null
): string {
  const off =
    savesCents > 0
      ? `takes ${formatCents(savesCents)} off the charter`
      : "comes off once the charter has a price";
  const only =
    openTo === "PICKED"
      ? " Picked guests only."
      : openTo === "FIRST_BOOKING"
        ? " First bookings only."
        : "";
  return `Works for ${guest}: ${off}.${only}`;
}

/** A trip's code while it has no price: "HOLIDAY is on it: 10% off the charter once it has a price." */
export function codeWaitsWords(terms: OfferTerms): string {
  return `${terms.code} is on it: ${dealWords(terms)} the charter once it has a price.`;
}
