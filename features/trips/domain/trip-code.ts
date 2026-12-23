import {
  offerChangeRefusal,
  offerMinimumWarning,
  offerProblem,
  overLimitNote,
  spentCodeNote,
  tripTakesCodes,
} from "@/features/offers/domain/offer-rules";
import type { OfferTerms, OfferUse, SpentCode } from "@/features/offers/offer.types";
import type { BookingSource, TripStage } from "@/shared/domain/values";
import type { RuleViolation } from "@/shared/lib/errors";
import type { Cents } from "@/shared/money";

/**
 * A trip's code as staff see it on the trip page and in the price editor, and the warnings it
 * gives. Pure: features/offers has the rules, this puts them together for one trip.
 */

/** What decides whether a trip takes a code at all (tripTakesCodes). */
export interface TripKind {
  customerBrokerId: string | null;
  assignedToBroker: boolean;
  source: BookingSource;
}

/** The trip page's code (TripPageVM). */
export interface TripCodeView {
  /** The code on the trip, or null. */
  offer: {
    /** What the price editor's live total passes to draftLines (PriceInput.offer). */
    terms: OfferTerms;
    /**
     * What staff should know while it's on: the guest used it up on another trip, it's under its
     * minimum or past its limit, or this is a broker's trip now.
     */
    warnings: string[];
  } | null;
  /** Why no code can be put on, changed or taken off now; null when one can. */
  offerLocked: string | null;
}

/** The trip has a code, but codes aren't for a trip like it is now. It keeps the code. */
const wrongKindWords = (code: string): string =>
  `${code} is on this trip, but codes aren't for a broker's trips or ones from booking sites. The code still comes off.`;

export function tripCodeView(t: {
  terms: OfferTerms | null;
  /** Its uses, for staff who may see them; null says nothing about the limit. */
  use: OfferUse | null;
  /** Its guest used it up on another trip, for staff who may see that one (getSpentCode). */
  spent: SpentCode | null;
  /** The CHARTER lines added up; null while no boat has a price. */
  charterCents: Cents | null;
  stage: TripStage;
  /** Money received, or a payment still clearing. */
  paid: boolean;
  kind: TripKind;
  now: Date;
}): TripCodeView {
  const takesCodes = tripTakesCodes(t.kind);
  const locked = offerChangeRefusal({ stage: t.stage, paid: t.paid })?.message ?? null;
  if (t.terms === null) {
    // The same words a code typed on it would be refused with.
    const refused = offerProblem({
      offer: null,
      used: 0,
      guest: null,
      takesCodes,
      charterCents: null,
      now: t.now,
    });
    return { offer: null, offerLocked: locked ?? (takesCodes ? null : (refused?.message ?? null)) };
  }
  const minimum =
    t.charterCents === null ? null : offerMinimumWarning(t.terms, t.charterCents)?.message;
  const warnings = [
    t.spent && `${spentCodeNote(t.spent)} It comes off if they pay online.`,
    minimum,
    t.use && overLimitNote(t.use),
    takesCodes ? null : wrongKindWords(t.terms.code),
  ].filter((w): w is string => Boolean(w));
  return { offer: { terms: t.terms, warnings }, offerLocked: locked };
}

/**
 * The warning when an edit gives a trip that has a code a source codes aren't for (a broker's, a
 * booking site's). Staff may still do it, and the trip keeps the code.
 */
export function codeOnSource(offer: OfferTerms, source: BookingSource): RuleViolation[] {
  const kind = { customerBrokerId: null, assignedToBroker: false, source };
  if (tripTakesCodes(kind)) return [];
  return [{ code: "OFFER_SOURCE", message: wrongKindWords(offer.code), hard: false }];
}
