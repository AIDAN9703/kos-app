import type { RateUnit } from "@/shared/domain/values";
import { assertCents } from "./cents";
import { serviceFeeCents } from "./lines";
import type { Bps, Cents, RateFact } from "./types";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const HUNDRED = BigInt(100);
const ONE = BigInt(1);

/**
 * The guest price worked out from the owner's net (rule 3.2): net plus the
 * markup, rounded up to the next roundToCents. Integers only:
 * ((net × (100 + m) + 100·r − 1) / (100·r)) × r.
 */
export function guestPriceFromNet(
  netCents: Cents,
  markupPercent: number,
  roundToCents: Cents
): Cents {
  assertCents(netCents, "netCents");
  if (netCents < 0) throw new RangeError(`netCents must be 0 or more, got ${netCents}`);
  if (!Number.isSafeInteger(markupPercent) || markupPercent < 0) {
    throw new RangeError(`markupPercent must be a whole percent, 0 or more, got ${markupPercent}`);
  }
  assertCents(roundToCents, "roundToCents");
  if (roundToCents < 1)
    throw new RangeError(`roundToCents must be at least 1, got ${roundToCents}`);
  const step = BigInt(roundToCents);
  const marked = BigInt(netCents) * (HUNDRED + BigInt(markupPercent));
  return assertCents(Number(((marked + HUNDRED * step - ONE) / (HUNDRED * step)) * step), "result");
}

/**
 * The owner's net suggested from a guest price (PORTALS 9.8, Fill nets and
 * the Set owner sheet): price ÷ (1 + markup), rounded down to a multiple of
 * roundToCents, so the net's own guest price (guestPriceFromNet) never comes
 * out above the price the guest sees now. Integers only:
 * floor(price × 100 / ((100 + m) × r)) × r.
 */
export function suggestedNetFromPrice(
  guestPriceCents: Cents,
  markupPercent: number,
  roundToCents: Cents
): Cents {
  assertCents(guestPriceCents, "guestPriceCents");
  if (guestPriceCents < 0) {
    throw new RangeError(`guestPriceCents must be 0 or more, got ${guestPriceCents}`);
  }
  if (!Number.isSafeInteger(markupPercent) || markupPercent < 0) {
    throw new RangeError(`markupPercent must be a whole percent, 0 or more, got ${markupPercent}`);
  }
  assertCents(roundToCents, "roundToCents");
  if (roundToCents < 1)
    throw new RangeError(`roundToCents must be at least 1, got ${roundToCents}`);
  const step = BigInt(roundToCents);
  const units = (BigInt(guestPriceCents) * HUNDRED) / ((HUNDRED + BigInt(markupPercent)) * step);
  return assertCents(Number(units * step), "result");
}

/**
 * The trip's length. hours can be fractional. A length counts as whole days
 * when it is a whole number of 24-hour days, give or take the one hour a DST
 * change adds or removes; whole weeks are whole days in sevens.
 *
 * Without the boat's time zone this can't tell a DST change from an hour
 * more or less, so the hour is allowed on every length of a day or more:
 * 23 h and 25 h are 1 day, 47 h and 49 h are 2, 71 h is 3, 167 h and 169 h are
 * a week. A trip an hour over a whole day is priced at the whole-day rate.
 */
export function tripLength(
  startsAt: Date,
  endsAt: Date
): { hours: number; wholeDays: number | null; wholeWeeks: number | null } {
  const ms = endsAt.getTime() - startsAt.getTime();
  const days = Math.round(ms / DAY_MS);
  const off = Math.abs(ms - days * DAY_MS);
  const wholeDays = days >= 1 && (off === 0 || off === HOUR_MS) ? days : null;
  return {
    hours: ms / HOUR_MS,
    wholeDays,
    wholeWeeks: wholeDays !== null && wholeDays % 7 === 0 ? wholeDays / 7 : null,
  };
}

/**
 * The rates pricing may use: active, with a guest price. Old rates of 0 were
 * kept as 0 by the rebuild (SCHEMA 10), and a 0 rate is no rate: the trip is
 * priced by hand, never as a free charter.
 */
function pricedRates(rates: readonly RateFact[]): RateFact[] {
  return rates.filter((r) => r.isActive && r.guestPriceCents > 0);
}

type Charter = {
  rateId: string;
  quantity: number;
  unitCents: Cents;
  ownerNetPerUnitCents: Cents | null;
};

/** The rate of this unit that covers count units in whole multiples, the longest such rate first. */
function bestRate(rates: readonly RateFact[], unit: RateUnit, count: number): Charter | null {
  const fits = rates
    .filter((r) => r.unit === unit && r.quantity > 0 && count % r.quantity === 0)
    .sort((a, b) => b.quantity - a.quantity);
  const rate = fits[0];
  if (!rate) return null;
  return {
    rateId: rate.id,
    quantity: count / rate.quantity,
    unitCents: rate.guestPriceCents,
    ownerNetPerUnitCents: rate.ownerNetCents,
  };
}

/**
 * The charter line from the boat's active, priced rates (pricedRates), or
 * null for staff to price by hand:
 * 1. an HOUR rate of exactly the trip's length, once;
 * 2. else whole weeks, with a WEEK rate;
 * 3. else whole days, with a DAY rate.
 * Within a unit the longest rate that fits in whole multiples wins (a 2-day
 * rate twice for 4 days), so a 1-day rate is used once per day.
 */
export function charterFromRates(
  rates: readonly RateFact[],
  startsAt: Date,
  endsAt: Date
): Charter | null {
  const active = pricedRates(rates);
  const { hours, wholeDays, wholeWeeks } = tripLength(startsAt, endsAt);
  const hourly = active.find((r) => r.unit === "HOUR" && r.quantity === hours);
  if (hourly) {
    return {
      rateId: hourly.id,
      quantity: 1,
      unitCents: hourly.guestPriceCents,
      ownerNetPerUnitCents: hourly.ownerNetCents,
    };
  }
  return (
    (wholeWeeks !== null ? bestRate(active, "WEEK", wholeWeeks) : null) ??
    (wholeDays !== null ? bestRate(active, "DAY", wholeDays) : null)
  );
}

/** The rate's net × quantity. None for a house boat, without a charter, or without a net. */
export function suggestedOwnerPayCents(i: {
  isHouse: boolean;
  charter: ReturnType<typeof charterFromRates>;
}): Cents | null {
  if (i.isHouse || !i.charter || i.charter.ownerNetPerUnitCents === null) return null;
  return assertCents(i.charter.ownerNetPerUnitCents * i.charter.quantity, "owner pay");
}

/**
 * The all-in "from" price (rule 4.1): the cheapest active, priced rate
 * (pricedRates) + the cleaning fee + the service fee on both.
 */
export function allInFromCents(i: {
  rates: readonly RateFact[];
  cleaningFeeCents: Cents | null;
  serviceFeeBps: Bps;
}): Cents | null {
  const prices = pricedRates(i.rates).map((r) => assertCents(r.guestPriceCents));
  if (prices.length === 0) return null;
  const base = assertCents(Math.min(...prices) + assertCents(i.cleaningFeeCents ?? 0), "base");
  return assertCents(base + serviceFeeCents(base, i.serviceFeeBps), "result");
}
