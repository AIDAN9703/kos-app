import { offerCents, offerLineLabel } from "@/features/offers/domain/offer-rules";
import type { OfferTerms } from "@/features/offers/offer.types";
import type { LineKind } from "@/shared/domain/values";
import { RuleError, type RuleViolation } from "@/shared/lib/errors";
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
  /** The offer whose code this DISCOUNT line is; null on a hand discount and every other line. */
  offerId: string | null;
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
  /** The code on the trip: its own DISCOUNT line, off the charter only. Null without one. */
  offer: OfferTerms | null;
  /** The hand discount, ≥ 0: a DISCOUNT line of −discountCents, apart from the code's. */
  discountCents: Cents;
  other: { tripBoatId: string | null; label: string; cents: Cents }[];
  /** Empty until the accountant says otherwise. */
  tax: { label: string; cents: Cents }[];
  serviceFeeBps: Bps;
}

/** The charter lines added up, before any discount: what a code is worked out on. */
export function charterCentsOf(
  lines: readonly { kind: LineKind; unitCents: Cents; quantity: number }[]
): Cents {
  return sumCents(lines.filter((l) => l.kind === "CHARTER").map((l) => l.unitCents * l.quantity));
}

/** A DISCOUNT line an admin gave by hand: never the code's (offerId), which has its own rules. */
export function isHandDiscount(l: { kind: LineKind; offerId: string | null }): boolean {
  return l.kind === "DISCOUNT" && l.offerId === null;
}

/**
 * The lines agree with the code on the trip (trip.offer_id): no other offer's line, and the code's
 * own line whenever a boat has a price. Anything else is a bug in how they were built, and would
 * charge the guest the wrong price: throws before a line is written.
 */
export function assertOfferLine(
  lines: readonly Pick<DraftLine, "kind" | "offerId">[],
  tripOfferId: string | null
): void {
  const codes = lines.filter((l) => l.offerId !== null);
  if (codes.some((l) => l.offerId !== tripOfferId || l.kind !== "DISCOUNT") || codes.length > 1) {
    throw new Error("The price has a code's line that isn't the trip's code");
  }
  if (tripOfferId !== null && codes.length === 0 && lines.some((l) => l.kind === "CHARTER")) {
    throw new Error("The trip has a code, but its price has no line for it");
  }
}

type Draft = Omit<DraftLine, "sortOrder">;

/** The lines a discount is taken off: the fee base before any discount. */
const BASE_BEFORE_DISCOUNT: readonly LineKind[] = ["CHARTER", "CLEANING", "ADD_ON", "OTHER"];

function draft(l: Pick<Draft, "kind" | "label" | "unitCents"> & Partial<Draft>): Draft {
  return {
    quantity: 1,
    tripBoatId: null,
    addOnId: null,
    kosCostCents: null,
    vendor: null,
    rateId: null,
    offerId: null,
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
 * charter and cleaning, the add-ons, other lines, the code, the hand
 * discount, the one service fee (on the fee base after both; none when it
 * comes to 0), then tax. sortOrder follows that order.
 *
 * The code's line is worked out here from its terms (offerCents of every
 * charter line together), so each reprice gives the same deal. It's there
 * whenever a boat has a charter, and not while the trip has no price. The
 * hand discount can take off at most what the code leaves (RuleError
 * DISCOUNT_OVER_PRICE), so the total never goes below the tax.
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
  lines.forEach(assertDraft);
  const sumOf = (kinds: readonly LineKind[]): Cents =>
    sumCents(lines.filter((l) => kinds.includes(l.kind)).map((l) => l.unitCents * l.quantity));
  const codeOff = i.offer === null ? 0 : offerCents(i.offer, charterCentsOf(lines));
  const beforeDiscount = sumOf(BASE_BEFORE_DISCOUNT) - codeOff;
  if (i.offer !== null && i.boats.length > 0) {
    lines.push(
      draft({
        kind: "DISCOUNT",
        label: offerLineLabel(i.offer),
        unitCents: 0 - codeOff,
        offerId: i.offer.offerId,
      })
    );
  }
  if (i.discountCents > 0) {
    lines.push(draft({ kind: "DISCOUNT", label: "Discount", unitCents: -i.discountCents }));
  }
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
 * Rule 13: a discount is an admin's to give (trip:discount: admins and super
 * admins). Said to Operations and brokers alike, so not "the KOS team":
 * Operations are the team too.
 */
export const DISCOUNT_REFUSED = "Only an admin can give a discount.";

/** A marketplace trip has no service fee, so it's an admin's to log too (trip:discount). */
export const MARKETPLACE_REFUSED = "Only an admin can log a marketplace trip.";

/**
 * A price typed under its listed one (rule 13): cleaning under the boat's
 * fee, a catalog add-on under its price (a charter: charterUnderRate). Only
 * an admin (trip:discount) goes lower; anyone may go higher. Empty when it
 * isn't under, or nothing is listed. Null cents is none.
 */
export function underListPrice(
  what: string,
  cents: Cents | null,
  listCents: Cents | null
): RuleViolation[] {
  if (listCents === null || (cents ?? 0) >= listCents) return [];
  return [
    {
      code: "UNDER_LIST_PRICE",
      message: `${what} can't go under ${formatCents(listCents)}: only an admin can price it lower.`,
      hard: true,
    },
  ];
}

/**
 * A boat with no charter: no rate fits the trip's length and no price was
 * typed. Whoever may discount types one; anyone bound by the rate card
 * (`rateCardFloor`: Operations and brokers) can't, so it's an admin's.
 */
export function noPrice(boatName: string, rateCardFloor: boolean): RuleViolation {
  return {
    code: "NO_PRICE",
    message: `${boatName} has no rate for a trip this long: ${rateCardFloor ? "only an admin can price it" : "enter its price"}.`,
    hard: true,
  };
}

/**
 * Rule 13 for a charter typed by someone bound by the rate card (Operations,
 * a broker): the boat's rate for the length or more. With no rate for the
 * length there's nothing to price from, so only an admin prices it.
 */
export function charterUnderRate(
  boatName: string,
  cents: Cents,
  rateCents: Cents | null
): RuleViolation[] {
  if (rateCents === null) return [noPrice(boatName, true)];
  return underListPrice(`The charter for ${boatName}`, cents, rateCents);
}

/** RuleError code: the guest's booking had another total than the page showed. */
export const PRICE_CHANGED = "PRICE_CHANGED";

/**
 * Said when a guest's booking or payment stopped because its price isn't the one they saw (or its
 * code no longer works): what it costs now, and that they press again. Null: no rate covers it
 * now, so staff price it after the request.
 */
export function newPriceWords(
  totalCents: Cents | null,
  stopped: "booked" | "charged" = "booked"
): string {
  return totalCents === null
    ? "Nothing was booked. We'll price this length for you: press again to send your request."
    : `Nothing was ${stopped}. It's now ${formatCents(totalCents)}: check the price, then press again.`;
}

/**
 * A guest is never charged a total they weren't shown: the total on their screen
 * (expectedTotalCents, 0 while the page showed no price; or the amount on the trip page's Pay
 * button) against the one the server worked out.
 */
export function priceChanged(
  shownCents: Cents,
  totalCents: Cents | null,
  stopped?: "booked" | "charged"
): RuleViolation[] {
  if (shownCents === (totalCents ?? 0)) return [];
  return [
    {
      code: PRICE_CHANGED,
      message: `The price changed. ${newPriceWords(totalCents, stopped)}`,
      hard: true,
    },
  ];
}
