import { RATE_UNITS, type RateUnit } from "@/shared/domain/values";
import { InvalidFields } from "@/shared/lib/errors";
import { guestPriceFromNet } from "@/shared/money";

/**
 * Input checks and wording shared by the boat use cases. Not a use case
 * itself, so the barrel doesn't export it.
 */

/** A whole number in range, or InvalidFields on `field`. */
export function wholeNumber(
  value: number,
  field: string,
  range: { min: number; max?: number },
  what: string
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < range.min ||
    (range.max !== undefined && value > range.max)
  ) {
    const bound = range.max === undefined ? `${range.min} or more` : `${range.min} to ${range.max}`;
    throw new InvalidFields({ [field]: [`${what} must be a whole number, ${bound}.`] });
  }
  return value;
}

/** Whole cents, 0 or more, or InvalidFields on `field`. */
export function centsInput(value: number, field: string, what: string): number {
  return wholeNumber(value, field, { min: 0 }, what);
}

export function rateUnit(value: string, field: string): RateUnit {
  if (!(RATE_UNITS as readonly string[]).includes(value)) {
    throw new InvalidFields({ [field]: ["A rate is by the hour, the day or the week."] });
  }
  return value as RateUnit;
}

/** "4 hours", "1 day", "2 weeks". */
export function rateLengthLabel(unit: RateUnit, quantity: number): string {
  const word = unit === "HOUR" ? "hour" : unit === "DAY" ? "day" : "week";
  return `${quantity} ${word}${quantity === 1 ? "" : "s"}`;
}

/**
 * The guest price that follows the owner's net (rule 3.2): the net plus the
 * boat's markup, rounded up to the policy's step. Null without a net.
 */
export function priceFromNet(
  netCents: number | null,
  markupPercent: number,
  priceRoundingCents: number
): number | null {
  return netCents === null ? null : guestPriceFromNet(netCents, markupPercent, priceRoundingCents);
}

/**
 * Whether staff set the guest price (rule 3.4), from what the editor sent:
 * a price typed in is staff's, even when it equals what the net gives, and
 * a price left out (null) follows the net. A rate with no net (a house
 * boat's) always has a staff price. The data migration (SCHEMA 8.4) had no
 * record of intent and compared the prices instead.
 */
export function setByStaff(typedPriceCents: number | null, ownerNetCents: number | null): boolean {
  return typedPriceCents !== null || ownerNetCents === null;
}
