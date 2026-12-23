import { newPriceWords } from "@/features/trips/domain/pricing";
import type { BoatQuote } from "@/features/trips/my-trips.types";
import type { RefusedCode } from "./OfferCode";

/** The trip a price was asked for: what every new price and the booking are asked with. */
export function pricedTrip(quote: BoatQuote) {
  return {
    boatId: quote.boatId,
    startsAt: quote.startsAt,
    endsAt: quote.endsAt,
    guestCount: quote.guestCount,
  };
}

/**
 * Said by the button when a press only checked the code in the box: nothing was booked, and why.
 * A code that doesn't work left the price as it was, so its reason is what there is to say.
 */
export function checkedCodeWords(
  quote: Pick<BoatQuote, "offer" | "priced" | "totalCents">
): string {
  if (quote.offer?.ok === false) {
    return `${quote.offer.message} Nothing was booked. Press again to book without it.`;
  }
  return newPriceWords(quote.priced ? quote.totalCents : null);
}

/**
 * The refused code to ask about again once we know who they are, or null when that can't change the
 * answer: one for certain guests, or one that is used up, since its last use may be on an open
 * request of their own.
 */
export function codeToRetry(refused: RefusedCode | null): string | null {
  return refused?.reason === "SIGN_IN" || refused?.reason === "USED_UP" ? refused.code : null;
}

/** The add-ons with a quantity, as the server takes them. */
export function pickedAddOns(quantities: Record<string, number>) {
  return Object.entries(quantities)
    .filter(([, quantity]) => quantity > 0)
    .map(([addOnId, quantity]) => ({ addOnId, quantity }));
}

/** What the booking button sends, for the price that's on the page. */
export function bookingInput(
  quote: BoatQuote,
  form: {
    quantities: Record<string, number>;
    occasion: string;
    notes: string;
    smsConsent: boolean;
    agreed: boolean;
  }
) {
  return {
    boat: pricedTrip(quote),
    addOns: pickedAddOns(form.quantities),
    occasion: form.occasion.trim() || null,
    guestNotes: form.notes.trim() || null,
    smsConsent: form.smsConsent,
    termsAgreed: form.agreed,
    // Only a code the price has on it: one that was refused would refuse the booking too.
    offerCode: quote.offer?.ok ? quote.offer.code : null,
    // What the button says: the server books nothing at another total (0 when it has no price yet).
    expectedTotalCents: quote.totalCents,
  };
}
