import type { LineKind } from "@/shared/domain/values";
import { RuleError } from "@/shared/lib/errors";
import { assertCents, formatCents, sumCents } from "@/shared/money/cents";
import { feeBaseCents, lineSignOk, serviceFeeCents } from "@/shared/money/lines";
import type { Bps, Cents } from "@/shared/money/types";

/** A priced line before it's written (refund credits are written by payments, never here). */
export interface DraftLine {
  kind: Exclude<LineKind, "REFUND_CREDIT">;
  label: string;
  quantity: number;
  unitCents: Cents;
  tripBoatId: string | null;
  addOnId: string | null;
  kosCostCents: Cents | null;
  vendor: string | null;
  rateId: string | null;
  sortOrder: number;
}

export interface PriceInput {
  boats: {
    tripBoatId: string;
    boatName: string;
    charter: { unitCents: Cents; quantity: number; rateId: string | null };
    cleaningCents: Cents | null;
  }[];
  addOns: {
    tripBoatId: string | null;
    addOnId: string | null;
    label: string;
    quantity: number;
    unitCents: Cents;
    kosCostCents: Cents | null;
    vendor: string | null;
  }[];
  /** ≥ 0; becomes one DISCOUNT line of −discountCents. */
  discountCents: Cents;
  other: { tripBoatId: string | null; label: string; cents: Cents }[];
  /** Empty until the accountant says otherwise. */
  tax: { label: string; cents: Cents }[];
  serviceFeeBps: Bps;
}

type Draft = Omit<DraftLine, "sortOrder">;

/** The lines a discount is taken off: the fee base before the discount. */
const BASE_BEFORE_DISCOUNT: readonly LineKind[] = ["CHARTER", "CLEANING", "ADD_ON", "OTHER"];

function draft(l: Pick<Draft, "kind" | "label" | "unitCents"> & Partial<Draft>): Draft {
  return {
    quantity: 1,
    tripBoatId: null,
    addOnId: null,
    kosCostCents: null,
    vendor: null,
    rateId: null,
    ...l,
  };
}

function assertDraft(l: Draft): void {
  if (!Number.isSafeInteger(l.quantity) || l.quantity < 1) {
    throw new RangeError(`${l.label}: quantity must be a whole number, 1 or more`);
  }
  assertCents(l.unitCents, `${l.label} unitCents`);
  if (!lineSignOk(l.kind, l.unitCents * l.quantity)) {
    throw new RangeError(`${l.label}: a ${l.kind} line can't be ${l.unitCents * l.quantity} cents`);
  }
  if (l.kosCostCents !== null && assertCents(l.kosCostCents, `${l.label} kosCostCents`) < 0) {
    throw new RangeError(`${l.label}: kosCostCents must be 0 or more`);
  }
}

/**
 * The trip's priced lines, in the order the guest reads them: each boat's
 * charter and cleaning, the add-ons, other lines, the discount, the one
 * service fee (on the fee base after the discount; none when it comes to 0),
 * then tax. sortOrder follows that order. A discount can take off at most
 * everything it's taken from (RuleError DISCOUNT_OVER_PRICE), so the total
 * never goes below the tax.
 */
export function draftLines(i: PriceInput): DraftLine[] {
  if (assertCents(i.discountCents, "discountCents") < 0) {
    throw new RangeError("discountCents must be 0 or more");
  }
  const lines: Draft[] = [];
  for (const b of i.boats) {
    lines.push(
      draft({
        kind: "CHARTER",
        label: `Charter · ${b.boatName}`,
        quantity: b.charter.quantity,
        unitCents: b.charter.unitCents,
        tripBoatId: b.tripBoatId,
        rateId: b.charter.rateId,
      })
    );
    if (b.cleaningCents !== null && b.cleaningCents > 0) {
      lines.push(
        draft({
          kind: "CLEANING",
          label: `Cleaning · ${b.boatName}`,
          unitCents: b.cleaningCents,
          tripBoatId: b.tripBoatId,
        })
      );
    }
  }
  for (const a of i.addOns) {
    lines.push(
      draft({
        kind: "ADD_ON",
        label: a.label,
        quantity: a.quantity,
        unitCents: a.unitCents,
        tripBoatId: a.tripBoatId,
        addOnId: a.addOnId,
        kosCostCents: a.kosCostCents,
        vendor: a.vendor,
      })
    );
  }
  for (const o of i.other) {
    lines.push(
      draft({ kind: "OTHER", label: o.label, unitCents: o.cents, tripBoatId: o.tripBoatId })
    );
  }
  if (i.discountCents > 0) {
    lines.push(draft({ kind: "DISCOUNT", label: "Discount", unitCents: -i.discountCents }));
  }
  lines.forEach(assertDraft);
  const beforeDiscount = sumCents(
    lines.filter((l) => BASE_BEFORE_DISCOUNT.includes(l.kind)).map((l) => l.unitCents * l.quantity)
  );
  if (i.discountCents > beforeDiscount) {
    throw new RuleError([
      {
        code: "DISCOUNT_OVER_PRICE",
        message: `The discount of ${formatCents(i.discountCents)} is more than the ${formatCents(beforeDiscount)} it comes off.`,
        hard: true,
      },
    ]);
  }
  const fee = serviceFeeCents(
    feeBaseCents(lines.map((l) => ({ kind: l.kind, amountCents: l.unitCents * l.quantity }))),
    i.serviceFeeBps
  );
  if (fee > 0) lines.push(draft({ kind: "SERVICE_FEE", label: "Service fee", unitCents: fee }));
  for (const t of i.tax) {
    const tax = draft({ kind: "TAX", label: t.label, unitCents: t.cents });
    assertDraft(tax);
    lines.push(tax);
  }
  return lines.map((l, sortOrder) => ({ ...l, sortOrder }));
}

/**
 * The discount is above maxBps of the fee base before the discount (rule
 * 13: brokers up to 10%, more needs an admin). Compared exactly, in integers.
 */
export function discountOverLimit(
  lines: readonly Pick<DraftLine, "kind" | "unitCents" | "quantity">[],
  maxBps: Bps
): boolean {
  const amount = (kinds: readonly LineKind[]) =>
    sumCents(lines.filter((l) => kinds.includes(l.kind)).map((l) => l.unitCents * l.quantity));
  const discount = -amount(["DISCOUNT"]);
  if (discount <= 0) return false;
  const base = Math.max(0, amount(BASE_BEFORE_DISCOUNT));
  return BigInt(discount) * BigInt(10_000) > BigInt(maxBps) * BigInt(base);
}
