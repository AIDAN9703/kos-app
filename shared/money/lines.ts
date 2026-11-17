import {
  CREDIT_LINE_KINDS,
  FEE_BASE_KINDS as FEE_BASE_KIND_LIST,
  type LineKind,
} from "@/shared/domain/values";
import { assertCents, mulBps, mulRatio, sumCents } from "./cents";
import type { Bps, Cents, LineFact } from "./types";

type Line = Pick<LineFact, "kind" | "amountCents">;

/** The lines the service fee is charged on: the charter, cleaning, add-ons and other, after the discount (Luke #4). */
export const FEE_BASE_KINDS: readonly LineKind[] = FEE_BASE_KIND_LIST;
const CREDIT_KINDS: readonly LineKind[] = CREDIT_LINE_KINDS;

function sumOf(lines: readonly Line[], keep: (kind: LineKind) => boolean): Cents {
  return sumCents(lines.filter((l) => keep(l.kind)).map((l) => l.amountCents));
}

/** Σ the fee-base lines, floored at 0. Tax and refund credits are outside it. */
export function feeBaseCents(lines: readonly Line[]): Cents {
  return Math.max(
    0,
    sumOf(lines, (k) => FEE_BASE_KINDS.includes(k))
  );
}

/**
 * What the service fee is, in words a guest reads beside it. Never a card or
 * processing fee (rule 4.2): it's the same however the guest pays, and a fee
 * that reads like a card surcharge falls under the surcharge rules.
 */
export const SERVICE_FEE_NOTE =
  "One fee on every charter, the same however you pay. It covers the KOS Yachts booking platform and our team's support before and during your trip.";

/** The one SERVICE_FEE line: round(fee base × bps / 10000), half up. */
export function serviceFeeCents(feeBase: Cents, bps: Bps): Cents {
  return mulBps(Math.max(0, assertCents(feeBase, "feeBase")), bps);
}

/** What the trip costs: every line, refund credits included. */
export function tripTotalCents(lines: readonly Pick<LineFact, "amountCents">[]): Cents {
  return sumCents(lines.map((l) => l.amountCents));
}

/** The price before any refund lowered it: every line except REFUND_CREDIT. The discount stays in. */
export function totalBeforeCreditsCents(lines: readonly Line[]): Cents {
  return sumOf(lines, (k) => k !== "REFUND_CREDIT");
}

/** DISCOUNT and REFUND_CREDIT lines are ≤ 0, every other kind ≥ 0 (CHECK trip_line_sign). */
export function lineSignOk(kind: LineKind, amountCents: Cents): boolean {
  assertCents(amountCents);
  return CREDIT_KINDS.includes(kind) ? amountCents <= 0 : amountCents >= 0;
}

/**
 * The discount as a share of what it was taken off (the fee base before the
 * discount), rounded half up and capped at 10000: a discount can't take off
 * more than everything.
 */
export function discountBpsOfBase(lines: readonly Line[]): Bps {
  const discount = -sumOf(lines, (k) => k === "DISCOUNT");
  const base = sumOf(lines, (k) => k !== "DISCOUNT" && FEE_BASE_KINDS.includes(k));
  if (discount <= 0) return 0;
  if (base <= discount) return 10_000;
  return mulRatio(discount, 10_000, base);
}
