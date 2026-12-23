import { formatInTimeZone } from "date-fns-tz";
import {
  diffDays,
  endOfLocalDay,
  localDate,
  startOfLocalDay,
  TEAM_TIMEZONE,
  type LocalDate,
} from "@/shared/domain/local-time";
import { isMarketplace, type BookingSource, type TripStage } from "@/shared/domain/values";
import type { RuleViolation } from "@/shared/lib/errors";
import { assertCents, formatBps, formatCents, mulBps } from "@/shared/money/cents";
import { serviceFeeCents } from "@/shared/money/lines";
import { suggestedNetFromPrice } from "@/shared/money/rates";
import type { Bps, Cents } from "@/shared/money/types";
import type {
  OfferEmails,
  OfferFacts,
  OfferGuestFacts,
  OfferProblem,
  OfferProblemReason,
  OfferRow,
  OfferStatus,
  OfferTerms,
  SpentCode,
} from "../offer.types";

/**
 * The rules of a discount code ("offer"): whether it works, what it takes off, and what it leaves
 * KOS. Pure. The claim, the public price and the staff screens all ask these, so they never differ.
 */

// ----------------------------------------------------------------------------
// The code
// ----------------------------------------------------------------------------

/** 4 to 20 capitals and digits (CHECK offer_code_format). */
export const OFFER_CODE = /^[A-Z0-9]{4,20}$/;

/** A code as it's stored, from what someone typed: " holi day " → "HOLIDAY". */
export function cleanOfferCode(typed: string): string {
  return typed.replace(/\s+/g, "").toUpperCase();
}

/** The link that puts the code on a guest's booking (app/offer/[code]). */
export const offerPath = (code: string): string => `/offer/${code}`;

// ----------------------------------------------------------------------------
// Its days, on the team's calendar
// ----------------------------------------------------------------------------

/** starts_at for a first day: that day's midnight. */
export function offerStartsAt(day: LocalDate): Date {
  return startOfLocalDay(day, TEAM_TIMEZONE);
}

/** ends_at for a "Book by" day: that day's last second, so the code works all day. */
export function offerEndsAt(bookBy: LocalDate): Date {
  return endOfLocalDay(bookBy, TEAM_TIMEZONE);
}

/** The "Book by" day of an ends_at. */
export function bookByDay(endsAt: Date): LocalDate {
  return localDate(endsAt, TEAM_TIMEZONE);
}

/** Past this many days away, a day is said with its year. */
const NEAR_DAYS = 180;

/** "Jan 4", or "Jan 4, 2028" more than half a year away, when it could be read as another year's. */
export function offerDayWords(at: Date, now: Date): string {
  const days = diffDays(localDate(at, TEAM_TIMEZONE), localDate(now, TEAM_TIMEZONE));
  return formatInTimeZone(at, TEAM_TIMEZONE, Math.abs(days) <= NEAR_DAYS ? "MMM d" : "MMM d, yyyy");
}

// ----------------------------------------------------------------------------
// What it takes off
// ----------------------------------------------------------------------------

type Deal = Pick<OfferTerms, "percentBps" | "amountCents">;

/** An offer's terms, as pricing takes them. */
export function termsOf(
  o: Pick<OfferRow, "id" | "code" | "percentBps" | "amountCents" | "minCharterCents">
): OfferTerms {
  return {
    offerId: o.id,
    code: o.code,
    percentBps: o.percentBps,
    amountCents: o.amountCents,
    minCharterCents: o.minCharterCents,
  };
}

/**
 * What the code takes off, 0 or more: its percent of the charter (half up) or its amount, never
 * more than the charter. `charterCents` is the trip's CHARTER lines added up: cleaning, add-ons,
 * tax and the service fee are never part of it.
 */
export function offerCents(deal: Deal, charterCents: Cents): Cents {
  if (assertCents(charterCents, "charterCents") < 0) {
    throw new RangeError(`charterCents must be 0 or more, got ${charterCents}`);
  }
  const off =
    deal.percentBps !== null ? mulBps(charterCents, deal.percentBps) : (deal.amountCents ?? 0);
  return Math.min(charterCents, off);
}

const dollars = (cents: Cents): string => formatCents(cents, { showZeroCents: false });

/** "10% off", "$200 off". */
export function dealWords(deal: Deal): string {
  return `${deal.percentBps !== null ? formatBps(deal.percentBps) : dollars(deal.amountCents ?? 0)} off`;
}

/** The code's line on a price: "HOLIDAY: 10% off the charter". */
export function offerLineLabel(terms: Deal & Pick<OfferTerms, "code">): string {
  return `${terms.code}: ${dealWords(terms)} the charter`;
}

/** What a deal asks for: " of $2,000 or more, on a first booking". */
function conditions(o: Pick<OfferRow, "minCharterCents" | "openTo">): string {
  const minimum = o.minCharterCents === null ? "" : ` of ${dollars(o.minCharterCents)} or more`;
  return `${minimum}${o.openTo === "FIRST_BOOKING" ? ", on a first booking" : ""}`;
}

/** What it gives, in an email: "10% off the charter", "$200 off a charter of $2,000 or more". */
export function offerGives(o: Deal & Pick<OfferRow, "minCharterCents" | "openTo">): string {
  const charter = o.minCharterCents === null ? "the charter" : "a charter";
  return `${dealWords(o)} ${charter}${conditions(o)}`;
}

/**
 * The slim line on the website: "HOLIDAY: 10% off your charter. Book by Jan 4.",
 * "SAIL200: $200 off your charter of $2,000 or more, on a first booking."
 */
export function offerSiteWords(
  o: Pick<
    OfferRow,
    "code" | "percentBps" | "amountCents" | "minCharterCents" | "openTo" | "endsAt"
  >,
  now: Date
): string {
  const bookBy = o.endsAt === null ? "" : ` Book by ${offerDayWords(o.endsAt, now)}.`;
  return `${o.code}: ${dealWords(o)} your charter${conditions(o)}.${bookBy}`;
}

// ----------------------------------------------------------------------------
// Whether it works
// ----------------------------------------------------------------------------

/**
 * Which trips take a code at all: never a broker's own client, a trip that is a broker's (the
 * broker it's assigned to, or its source), or one from a booking site.
 */
export function tripTakesCodes(t: {
  customerBrokerId: string | null;
  assignedToBroker: boolean;
  source: BookingSource;
}): boolean {
  return (
    t.customerBrokerId === null &&
    !t.assignedToBroker &&
    t.source !== "BROKER" &&
    !isMarketplace(t.source)
  );
}

const problem = (reason: OfferProblemReason, message: string): OfferProblem => ({
  reason,
  message,
});

/** One answer for four cases, so nobody learns which codes exist by trying them. */
const NOT_VALID = problem("NOT_VALID", "That code isn't valid.");

/**
 * Why the code doesn't work here, or null when it does. The claim asks it with the offer's row
 * locked and the uses counted after the lock; the public price asks it without. Whether it can be
 * used on this kind of trip comes first and says nothing about the code, and a code that isn't
 * this guest's reads as unknown before its dates or limit are given away.
 */
export function offerProblem(f: OfferFacts): OfferProblem | null {
  if (!f.takesCodes) return problem("NOT_ON_THIS_TRIP", "Codes can't be used on this trip.");
  const o = f.offer;
  if (o === null || o.turnedOffAt !== null || f.now < o.startsAt) return NOT_VALID;
  if (o.openTo === "PICKED") {
    if (f.guest === null) return problem("SIGN_IN", "Sign in to use this code.");
    if (!f.guest.picked) return NOT_VALID;
  }
  if (o.endsAt !== null && f.now > o.endsAt) {
    return problem("ENDED", `That code ended on ${offerDayWords(o.endsAt, f.now)}.`);
  }
  if (f.guest?.usedIt) return problem("ALREADY_USED", "You've already used that code.");
  if (o.maxUses !== null && f.used >= o.maxUses) {
    return problem("USED_UP", "That code has been used up.");
  }
  if (o.openTo === "FIRST_BOOKING" && f.guest?.bookedBefore) {
    return problem("NOT_FIRST_BOOKING", "That code is for a first booking.");
  }
  if (f.charterCents !== null && underMinimum(o, f.charterCents)) {
    return problem(
      "UNDER_MINIMUM",
      `That code is for charters of ${dollars(o.minCharterCents!)} or more.`
    );
  }
  return null;
}

const underMinimum = (o: Pick<OfferRow, "minCharterCents">, charterCents: Cents): boolean =>
  o.minCharterCents !== null && charterCents < o.minCharterCents;

/** Beside a first-booking code while nobody is signed in: the booking checks it. */
export const FIRST_BOOKING_NOTE = "We'll check this is your first booking when you book.";

/** What to say beside a code that works so far, or null. */
export function offerNote(
  offer: Pick<OfferRow, "openTo">,
  guest: OfferGuestFacts | null
): string | null {
  return offer.openTo === "FIRST_BOOKING" && guest === null ? FIRST_BOOKING_NOTE : null;
}

/**
 * The same problem said to staff. The rules' own words are the guest's ("You've already used that
 * code."), so the ones about the guest are said over. `guest`: "Robin", or "this guest".
 */
export function staffProblemWords(p: OfferProblem, guest: string): string {
  switch (p.reason) {
    case "ALREADY_USED":
      return `That code was already used by ${guest}.`;
    case "NOT_FIRST_BOOKING":
      return `That code is for a first booking, and this isn't ${guest}'s first.`;
    case "NOT_ON_THIS_TRIP":
      return "Codes aren't for a broker's client or trip, or one from a booking site.";
    default:
      return p.message;
  }
}

/** A problem as a refused booking or price carries it (RuleError): code "OFFER_ENDED", always hard. */
export function offerViolation(p: OfferProblem, message = p.message): RuleViolation {
  return { code: `OFFER_${p.reason}`, message, hard: true };
}

// ----------------------------------------------------------------------------
// A code already on a trip
// ----------------------------------------------------------------------------

/** A code goes on or comes off only while the trip is Requested or Quoted, and never after money came in. */
export function offerChangeRefusal(t: {
  stage: TripStage;
  /** Money received, or a payment still clearing. */
  paid: boolean;
}): RuleViolation | null {
  if (t.stage !== "REQUESTED" && t.stage !== "QUOTED") {
    return {
      code: "OFFER_STAGE",
      message: "A code can only change while the trip is Requested or Quoted.",
      hard: true,
    };
  }
  if (t.paid) {
    return {
      code: "OFFER_PAID",
      message: "This trip has a payment on it, so its code can't change.",
      hard: true,
    };
  }
  return null;
}

/** To the guest, when their code comes off as they go to pay. The new price is said after it. */
export function spentCodeWords(s: SpentCode): string {
  return s.reason === "ALREADY_USED"
    ? `You've already used ${s.code}, so it came off.`
    : `${s.code} is for a first booking, so it came off.`;
}

/** The same to staff, with the trip that used it up. */
export function spentCodeNote(s: SpentCode): string {
  return s.reason === "ALREADY_USED"
    ? `This guest already used ${s.code} on ${s.tripRef}.`
    : `${s.code} is for a first booking, and this guest already booked ${s.tripRef}.`;
}

/**
 * For staff, when a trip that has the code is priced under its minimum (a request claimed before
 * it had a price, a cheaper boat). A warning to accept: the code still comes off.
 */
export function offerMinimumWarning(terms: OfferTerms, charterCents: Cents): RuleViolation | null {
  if (!underMinimum(terms, charterCents)) return null;
  return {
    code: "OFFER_MINIMUM",
    message: `${terms.code} is for charters of ${dollars(terms.minCharterCents!)} or more, and this one is ${dollars(charterCents)}. The code still comes off.`,
    hard: false,
  };
}

/** For staff, when reopening a trip takes its code past the limit. Never a refusal. `used` counts this trip. */
export function overLimitNote(u: {
  code: string;
  used: number;
  maxUses: number | null;
}): string | null {
  if (u.maxUses === null || u.used <= u.maxUses) return null;
  return `${u.code} is past its limit: used on ${u.used} trips, and the limit is ${u.maxUses}.`;
}

// ----------------------------------------------------------------------------
// The offer itself
// ----------------------------------------------------------------------------

/** What can't change once any trip, in any stage, has the offer, or people were emailed it. */
export const LOCKED_TERMS = [
  "code",
  "percentBps",
  "amountCents",
  "minCharterCents",
  "openTo",
] as const;
type LockedTerms = Pick<OfferRow, (typeof LOCKED_TERMS)[number]>;

/** The locked terms an edit would change; empty when it leaves them alone. */
export function changedLockedTerms(
  was: LockedTerms,
  next: LockedTerms
): (typeof LOCKED_TERMS)[number][] {
  return LOCKED_TERMS.filter((key) => was[key] !== next[key]);
}

/** People have the code in an email, or are about to. */
export function wasEmailed(e: OfferEmails): boolean {
  return e.welcomeOn || e.welcomeSent || e.campaigns.some((c) => c.status !== "DRAFT");
}

/** Where an offer stands. Turned off wins, then ended, then used up. */
export function offerStatus(
  o: Pick<OfferRow, "startsAt" | "endsAt" | "maxUses" | "turnedOffAt">,
  used: number,
  now: Date
): OfferStatus {
  if (o.turnedOffAt !== null) return "TURNED_OFF";
  if (o.endsAt !== null && now > o.endsAt) return "ENDED";
  if (o.maxUses !== null && used >= o.maxUses) return "USED_UP";
  return now < o.startsAt ? "COMING_UP" : "LIVE";
}

// ----------------------------------------------------------------------------
// The worked example on Make an offer
// ----------------------------------------------------------------------------

/** The charter it's worked on: $1,150, which is $1,000 to the owner at the usual markup. */
const EXAMPLE_CHARTER_CENTS: Cents = 115_000;
const USUAL_MARKUP_PERCENT = 15;
/** About what Stripe takes of a card payment: 2.9% and 30 cents. */
const CARD_FEE_BPS: Bps = 290;
const CARD_FEE_FIXED_CENTS: Cents = 30;

export interface OfferExample {
  charterCents: Cents;
  guestSavesCents: Cents;
  /** After the owner and the card fee. Below 0, KOS loses money. */
  kosKeepsCents: Cents;
  losesMoney: boolean;
  /** "On a $1,150 charter the guest saves $115 and KOS keeps about $45." */
  sentence: string;
}

/**
 * What the offer does on one usual charter: $1,150 with the usual 15% markup, paid by card, no
 * cleaning or add-ons. An amount whose minimum is higher is worked on that minimum instead, since
 * the code doesn't work on less. It says nothing about any real boat: most have no owner price.
 * It shows KOS's margin, so only for who may make offers (trip:discount).
 */
export function offerExample(
  deal: Pick<OfferTerms, "percentBps" | "amountCents" | "minCharterCents">,
  serviceFeeBps: Bps
): OfferExample {
  const charterCents = Math.max(EXAMPLE_CHARTER_CENTS, deal.minCharterCents ?? 0);
  const ownerCents = suggestedNetFromPrice(charterCents, USUAL_MARKUP_PERCENT, 1);
  const guestSavesCents = offerCents(deal, charterCents);
  const charged = charterCents - guestSavesCents;
  const guestPays = charged + serviceFeeCents(charged, serviceFeeBps);
  const cardFee = mulBps(guestPays, CARD_FEE_BPS) + CARD_FEE_FIXED_CENTS;
  const kosKeepsCents = guestPays - ownerCents - cardFee;
  const losesMoney = kosKeepsCents < 0;
  // Whole dollars, and a loss never rounds away to nothing.
  const about = Math.max(losesMoney ? 1 : 0, Math.round(Math.abs(kosKeepsCents) / 100)) * 100;
  return {
    charterCents,
    guestSavesCents,
    kosKeepsCents,
    losesMoney,
    sentence: `On a ${dollars(charterCents)} charter the guest saves ${dollars(guestSavesCents)} and KOS ${losesMoney ? "loses" : "keeps"} about ${dollars(about)}.`,
  };
}
