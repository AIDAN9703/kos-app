import { assertWhole } from "@/shared/domain/local-time";
import type { Bps, Cents } from "./types";

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const BPS_DENOMINATOR = BigInt(10_000);
const DOLLARS = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** The number, if it is whole cents (a safe integer). Throws RangeError otherwise. */
export function assertCents(n: number, what = "amount"): Cents {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} must be whole cents, got ${n}`);
  return n;
}

/** floor(n / d) for d > 0 (BigInt division truncates toward zero). */
function floorDiv(n: bigint, d: bigint): bigint {
  const q = n / d;
  return n < ZERO && n % d !== ZERO ? q - ONE : q;
}

/** n / d rounded half up (a tie goes toward +∞), for d > 0. */
function divRoundHalfUp(n: bigint, d: bigint): bigint {
  return floorDiv(TWO * n + d, TWO * d);
}

/** cents × bps / 10000, rounded half up. Exact: the product is taken in BigInt. */
export function mulBps(cents: Cents, bps: Bps): Cents {
  assertCents(cents, "cents");
  assertWhole(bps, "bps");
  return assertCents(
    Number(divRoundHalfUp(BigInt(cents) * BigInt(bps), BPS_DENOMINATOR)),
    "result"
  );
}

/** cents × num / den, rounded half up. den must be > 0. */
export function mulRatio(cents: Cents, num: Cents, den: Cents): Cents {
  assertCents(cents, "cents");
  assertCents(num, "num");
  assertCents(den, "den");
  if (den <= 0) throw new RangeError(`den must be more than 0, got ${den}`);
  return assertCents(Number(divRoundHalfUp(BigInt(cents) * BigInt(num), BigInt(den))), "result");
}

export function sumCents(values: readonly Cents[]): Cents {
  let total = 0;
  for (const v of values) total += assertCents(v);
  return assertCents(total, "sum");
}

/**
 * Splits total in proportion to the weights (each ≥ 0), by largest
 * remainder: every share is the floor of its exact share, and the cents left
 * over go to the largest remainders, the earlier weight first on a tie. The
 * shares always sum to total. A negative total splits as the negative of its
 * absolute value.
 */
export function splitProportionally(total: Cents, weights: readonly Cents[]): Cents[] {
  assertCents(total, "total");
  let sum = ZERO;
  weights.forEach((w, i) => {
    assertCents(w, `weight ${i}`);
    if (w < 0) throw new RangeError(`weight ${i} must be 0 or more, got ${w}`);
    sum += BigInt(w);
  });
  if (sum === ZERO) {
    if (total === 0) return weights.map(() => 0);
    throw new RangeError("Can't split an amount by weights that are all 0");
  }
  const whole = BigInt(Math.abs(total));
  const exact = weights.map((w) => whole * BigInt(w));
  const shares = exact.map((x) => x / sum);
  let left = Number(whole - shares.reduce((a, b) => a + b, ZERO));
  const byRemainder = exact
    .map((x, i) => ({ i, remainder: x % sum }))
    .sort((a, b) => (a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1));
  for (const { i } of byRemainder) {
    if (left === 0) break;
    shares[i] += ONE;
    left -= 1;
  }
  return shares.map((s) => (total < 0 ? 0 - Number(s) : Number(s)));
}

/** 1250 bps → "12.5%", 399 → "3.99%", 5000 → "50%". */
export function formatBps(bps: Bps): string {
  assertWhole(bps, "bps");
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(2).replace(/0$/, "")}%`;
}

/**
 * part as a share of whole, to a tenth of a percent, half up: "14.6%",
 * "86.5%", "10%". Null when whole is 0 or less: a share of nothing isn't one.
 */
export function percentOf(part: Cents, whole: Cents): string | null {
  assertCents(part, "part");
  if (assertCents(whole, "whole") <= 0) return null;
  const tenths = mulRatio(part, 1000, whole);
  return `${(tenths / 10).toFixed(1).replace(/\.0$/, "")}%`;
}

/**
 * A share already taken (0 to 1) in percentOf's words: to a tenth of a
 * percent, half up, no ".0": 0.4249 → "42.5%", 0.5 → "50%". For shares that
 * are ratios of counts or sums of shares, so every page writes them alike.
 */
export function ratioPercent(share: number): string {
  return `${(Math.round(share * 1000) / 10).toFixed(1).replace(/\.0$/, "")}%`;
}

/** "$1,234.50", "-$12.00". With showZeroCents: false, whole dollars drop the ".00". USD only. */
export function formatCents(cents: Cents, opts: { showZeroCents?: boolean } = {}): string {
  assertCents(cents, "cents");
  const abs = Math.abs(cents);
  const rest = abs % 100;
  const dollars = DOLLARS.format((abs - rest) / 100);
  const body =
    rest === 0 && opts.showZeroCents === false
      ? dollars
      : `${dollars}.${String(rest).padStart(2, "0")}`;
  return `${cents < 0 ? "-" : ""}$${body}`;
}

/** Money with a true minus: "−$320.00", "$2,140.00". With plus, money in says "+$2,140.00". */
export function signedCents(cents: Cents, opts: { plus?: boolean } = {}): string {
  return cents < 0 ? `−${formatCents(-cents)}` : `${opts.plus ? "+" : ""}${formatCents(cents)}`;
}
