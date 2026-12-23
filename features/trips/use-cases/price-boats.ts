import { offerMinimumWarning } from "@/features/offers/domain/offer-rules";
import type { OfferTerms } from "@/features/offers/offer.types";
import { RuleError, type RuleViolation } from "@/shared/lib/errors";
import {
  charterFromRates,
  suggestedOwnerPayCents,
  sumCents,
  tripTotalCents,
  type Cents,
} from "@/shared/money";
import type { BoatRuleFacts } from "../domain/boat-rules";
import {
  charterCentsOf,
  charterUnderRate,
  draftLines,
  isHandDiscount,
  noPrice,
  underListPrice,
  type DraftLine,
  type PriceInput,
} from "../domain/pricing";
import type { PriceTripInput, TripBoatRow, TripLineRow } from "../trip.types";

/**
 * The pure part of pricing: from a trip's boats, its current lines and what
 * staff (or a guest flow) asked for, to the lines draftLines writes and each
 * boat's owner pay. trip-pricing.ts reads and writes around it.
 */

/** A boat still on the trip, with what pricing reads about it. */
export interface PricingBoat {
  row: TripBoatRow;
  boatName: string;
  /** The trip boat's owner (the snapshot), not the boat's owner today. */
  ownerIsHouse: boolean;
  facts: BoatRuleFacts;
}

/** A line as events record it. A code's line says which by its label ("HOLIDAY: 10% off the charter"). */
export function lineSummary(
  l: Pick<TripLineRow, "kind" | "label" | "quantity" | "unitCents" | "amountCents" | "tripBoatId">
) {
  return {
    kind: l.kind,
    label: l.label,
    quantity: l.quantity,
    unitCents: l.unitCents,
    amountCents: l.amountCents,
    tripBoatId: l.tripBoatId,
  };
}

/**
 * The trip's current priced lines as a PriceInput, so a change can be
 * redrafted with every amount kept: each boat's charter and cleaning, the
 * add-ons, other lines, the hand discount and tax. The service fee is left out
 * (draftLines rebuilds it), and so is the code's line: it's worked out again
 * from `offer`, the terms of the code on the trip (tripOffer), never kept as an
 * amount. Refund credits aren't priced lines. Charter and cleaning labels
 * follow the boat's current name.
 */
export function priceInputFromLines(
  lines: readonly TripLineRow[],
  boatNames: ReadonlyMap<string, string>,
  serviceFeeBps: number,
  offer: OfferTerms | null
): PriceInput {
  const charters = new Map<string, TripLineRow[]>();
  for (const l of lines) {
    if (l.kind === "CHARTER" && l.tripBoatId) {
      charters.set(l.tripBoatId, [...(charters.get(l.tripBoatId) ?? []), l]);
    }
  }
  const boats: PriceInput["boats"] = [...charters.entries()].map(([tripBoatId, ls]) => {
    const cleaning = lines.filter((l) => l.kind === "CLEANING" && l.tripBoatId === tripBoatId);
    return {
      tripBoatId,
      boatName: boatNames.get(tripBoatId) ?? "Boat",
      charter:
        ls.length === 1
          ? { unitCents: ls[0].unitCents, quantity: ls[0].quantity, rateId: ls[0].rateId }
          : { unitCents: tripTotalCents(ls), quantity: 1, rateId: ls[0].rateId },
      cleaningCents: cleaning.length > 0 ? tripTotalCents(cleaning) : null,
    };
  });
  return {
    boats,
    addOns: lines
      .filter((l) => l.kind === "ADD_ON")
      .map((l) => ({
        tripBoatId: l.tripBoatId,
        addOnId: l.addOnId,
        label: l.label,
        quantity: l.quantity,
        unitCents: l.unitCents,
        kosCostCents: l.kosCostCents,
        vendor: l.vendor,
      })),
    offer,
    discountCents: 0 - tripTotalCents(lines.filter(isHandDiscount)),
    other: lines
      .filter((l) => l.kind === "OTHER")
      .map((l) => ({ tripBoatId: l.tripBoatId, label: l.label, cents: l.amountCents })),
    tax: lines
      .filter((l) => l.kind === "TAX")
      .map((l) => ({ label: l.label, cents: l.amountCents })),
    serviceFeeBps,
  };
}

/**
 * The boats a redraft after an edit touches: the ones already priced (a
 * charter line) and `also`. Boats staff haven't priced yet stay unpriced, so
 * an edit to one boat never fails on another with no rate.
 */
export function boatsToRedraft(
  boats: readonly PricingBoat[],
  current: readonly Pick<TripLineRow, "kind" | "tripBoatId">[],
  also: readonly string[] = []
): PricingBoat[] {
  return boats.filter(
    (b) =>
      also.includes(b.row.id) ||
      current.some((l) => l.kind === "CHARTER" && l.tripBoatId === b.row.id)
  );
}

/** How one boat is priced, from priceTrip's input (every field optional). */
type BoatSpec = Omit<PriceTripInput["boats"][number], "tripBoatId">;

export interface PricedBoat {
  tripBoatId: string;
  /** A new owner pay, or null to leave it as it is. */
  ownerPay: { cents: number | null; byHand: boolean } | null;
}

/**
 * Works out the lines and each boat's owner pay. For each boat:
 * - charter: the hand price if given; the boat's rate for the length with
 *   useRate; else the current charter line; else the rate (useRate false
 *   refuses it). No price at all is a hard NO_PRICE.
 * - cleaning: as given (null removes it); else the current cleaning line once
 *   the boat is priced; else the boat's cleaning fee.
 * - owner pay: as given, by hand; else from the rate's net (rule 11.1), but
 *   only while it was never set (owner_pay_set_at empty). An amount already
 *   there is never replaced automatically: migrated trip boats carry hand-set
 *   pay with no set-by, and owner pay moves held money. A house boat never
 *   has owner pay.
 * Add-ons are given in full; the hand discount and other lines are kept unless
 * given. The code (`offer`) is always the caller's to say, and its line is
 * worked out on the new charter. Tax lines are kept. With `rateCardFloor` (Operations or a broker,
 * rule 13), a charter or cleaning typed under the boat's rate or fee is
 * refused, and so is a charter on a boat with no rate for the length: only
 * an admin prices it.
 */
export function priceBoats(
  boats: readonly PricingBoat[],
  current: readonly TripLineRow[],
  spec: {
    boats: readonly (BoatSpec & { tripBoatId: string })[];
    addOns: PriceInput["addOns"];
    offer: OfferTerms | null;
    discountCents?: number;
    other?: PriceTripInput["other"];
  },
  serviceFeeBps: number,
  o: { rateCardFloor?: boolean } = {}
): { lines: DraftLine[]; boats: PricedBoat[] } {
  const keep = priceInputFromLines(
    current,
    new Map(boats.map((b) => [b.row.id, b.boatName])),
    serviceFeeBps,
    spec.offer
  );
  const violations: RuleViolation[] = [];
  const priced: PricedBoat[] = [];
  const input: PriceInput = {
    boats: [],
    addOns: spec.addOns,
    offer: spec.offer,
    discountCents: spec.discountCents ?? keep.discountCents,
    other:
      spec.other === undefined
        ? keep.other
        : spec.other.map((o) => ({
            tripBoatId: o.tripBoatId ?? null,
            label: o.label.trim() || "Other",
            cents: o.cents,
          })),
    tax: keep.tax,
    serviceFeeBps,
  };
  for (const b of boats) {
    const s: BoatSpec = spec.boats.find((x) => x.tripBoatId === b.row.id) ?? {};
    const fromRates = charterFromRates(b.facts.rates, b.row.startsAt, b.row.endsAt);
    const now = keep.boats.find((x) => x.tripBoatId === b.row.id);
    let charter: { unitCents: Cents; quantity: number; rateId: string | null } | null = null;
    if (s.charterUnitCents !== undefined) {
      charter = { unitCents: s.charterUnitCents, quantity: s.charterQuantity ?? 1, rateId: null };
    } else if (s.useRate === true) {
      charter = fromRates;
    } else if (now) {
      charter = now.charter;
    } else if (s.useRate !== false) {
      charter = fromRates;
    }
    if (charter === null) {
      violations.push(noPrice(b.boatName, o.rateCardFloor ?? false));
      continue;
    }
    const cleaningCents =
      s.cleaningCents !== undefined
        ? s.cleaningCents
        : now
          ? now.cleaningCents
          : b.facts.cleaningFeeCents;
    if (o.rateCardFloor && s.charterUnitCents !== undefined) {
      const rateCents = fromRates && fromRates.unitCents * fromRates.quantity;
      violations.push(
        ...charterUnderRate(b.boatName, charter.unitCents * charter.quantity, rateCents)
      );
    }
    if (o.rateCardFloor && s.cleaningCents !== undefined) {
      violations.push(
        ...underListPrice(`Cleaning for ${b.boatName}`, s.cleaningCents, b.facts.cleaningFeeCents)
      );
    }
    input.boats.push({ tripBoatId: b.row.id, boatName: b.boatName, charter, cleaningCents });

    let ownerPay: PricedBoat["ownerPay"] = null;
    if (s.ownerPayCents !== undefined) {
      if (b.ownerIsHouse && s.ownerPayCents !== null) {
        violations.push({
          code: "HOUSE_OWNER_PAY",
          message: `${b.boatName} is KOS's own boat: it has no owner pay.`,
          hard: true,
        });
      }
      ownerPay = { cents: s.ownerPayCents, byHand: true };
    } else if (!b.ownerIsHouse && b.row.ownerPaySetAt === null) {
      const suggested = suggestedOwnerPayCents({ isHouse: false, charter: fromRates });
      if (suggested !== null) ownerPay = { cents: suggested, byHand: false };
    }
    priced.push({ tripBoatId: b.row.id, ownerPay });
  }
  if (violations.length > 0) throw new RuleError(violations);
  return { lines: draftLines(input), boats: priced };
}

/** The rule warnings pricing gives: owner pay above what the guest pays for the boat. */
export function pricingWarnings(
  boats: readonly PricingBoat[],
  lines: readonly DraftLine[],
  ownerPay: ReadonlyMap<string, number | null>
): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const b of boats) {
    const pay = ownerPay.has(b.row.id) ? ownerPay.get(b.row.id)! : b.row.ownerPayCents;
    if (pay === null) continue;
    const charter = sumCents(
      lines
        .filter((l) => l.kind === "CHARTER" && l.tripBoatId === b.row.id)
        .map((l) => l.unitCents * l.quantity)
    );
    if (pay > charter) {
      out.push({
        code: "OWNER_PAY_OVER_CHARTER",
        // No amounts: a broker can see this warning, and owner pay is economics.
        message: `${b.boatName}'s owner pay is more than its charter: KOS would lose money on it.`,
        hard: false,
      });
    }
  }
  return out;
}

/**
 * The warning a code gives a new price: its charter is under the code's minimum (a request claimed
 * before it had a price, a cheaper boat, a shorter trip). The code still comes off once staff
 * accept it. Not said again while the charter stays the one already on the trip.
 */
export function offerWarnings(
  offer: OfferTerms | null,
  was: readonly TripLineRow[],
  next: readonly DraftLine[]
): RuleViolation[] {
  if (offer === null) return [];
  const charterCents = charterCentsOf(next);
  if (was.some((l) => l.kind === "CHARTER") && charterCentsOf(was) === charterCents) return [];
  const warning = offerMinimumWarning(offer, charterCents);
  return warning ? [warning] : [];
}
