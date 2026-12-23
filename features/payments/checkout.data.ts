import "server-only";

import { headers } from "next/headers";
import { cache } from "react";
import { z } from "zod";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { busyWindow } from "@/features/availability/domain/busy-window";
import { findBusyConflicts } from "@/features/availability/queries/busy-time.reads";
import { findImportClashes } from "@/features/availability/queries/imported-events.reads";
import { getRates } from "@/features/boats/queries/boat-rates.reads";
import { withCodeTry } from "@/features/offers/code-tries";
import { cleanOfferCode, offerCents } from "@/features/offers/domain/offer-rules";
import { checkMyCode } from "@/features/offers/my-offer.data";
import type { OfferTerms, QuotedOffer } from "@/features/offers/offer.types";
import { checkBoatWindow, type BoatRuleFacts } from "@/features/trips/domain/boat-rules";
import {
  draftLines,
  newPriceWords,
  PRICE_CHANGED,
  type PriceInput,
} from "@/features/trips/domain/pricing";
import type { BoatBookingOptions, BoatQuote, BookableRate } from "@/features/trips/my-trips.types";
import { getBoatRuleFacts } from "@/features/trips/queries/trip-boats.reads";
import { getAddOnPrices } from "@/features/trips/queries/trip-lines.reads";
import { assertMyTrip } from "@/features/trips/trip-access";
import type { TermsAgreed } from "@/features/trips/trip.types";
import { guestTripSchema, SEE_THE_PRICE } from "@/features/trips/trip.validation";
import * as tripUseCases from "@/features/trips/use-cases";
import { CHECKOUT_OPTIONS, type RateUnit } from "@/shared/domain/values";
import { guestActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import {
  AccessDenied,
  parseOrThrow,
  RuleError,
  UserFacingError,
  type RuleViolation,
} from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertSignedIn } from "@/shared/lib/utils/auth-utils";
import { getClientIp } from "@/shared/lib/utils/rate-limit";
import { wrongType } from "@/shared/lib/validation/common";
import { charterFromRates, serviceFeeCents, tripTotalCents } from "@/shared/money";
import { getPayment } from "./queries/payments.reads";
import {
  fulfillCheckoutFlow,
  startCheckoutFlow,
  startInstantBookFlow,
  type CheckoutVerification,
} from "./use-cases";

/**
 * The guest's checkout doors: paying for a trip from the trip page, Instant
 * Book and request to book from the boat page, the boat page's prices, and the
 * old Stripe return page.
 *
 * Booking or paying needs an account with a verified email (rule 2.2, lead
 * decision W3-3): a customer links to an account only through a proven
 * email, so an unproven one could pay a stranger's trip. The pages ask for the
 * emailed code first; the doors refuse without it (EMAIL_NOT_VERIFIED).
 *
 * Booking needs the "I agree to the Terms" tick, and so does a trip's first
 * payment when the guest hasn't agreed yet (prepareCheckout): it's recorded on
 * the trip with the address and browser the request came from.
 *
 * A booking carries the total the guest was shown, and the code they typed.
 * When the server's total differs, or the code doesn't work any more, nothing
 * is booked: the action answers with the new price (requoteBooking) and the
 * page asks them to press again. Every look at a code counts against its
 * address's tries (code-tries.ts), here and in the price.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The code the booking and trip pages answer with the "verify your email" step. */
export const EMAIL_NOT_VERIFIED = "EMAIL_NOT_VERIFIED";

/** Booking and paying need a proven email (rule 2.2). */
function requireVerifiedEmail(user: SessionUser): void {
  if (user.emailVerified) return;
  throw new RuleError([
    {
      code: EMAIL_NOT_VERIFIED,
      message: "Verify your email to book. We'll send you a code.",
      hard: true,
    },
  ]);
}

/** Where the guest's tick came from, as the request says it (capped: they're the browser's to send). */
async function termsAgreed(): Promise<TermsAgreed> {
  const ip = await getClientIp();
  const userAgent = (await headers()).get("user-agent")?.trim();
  return {
    ip: ip && ip !== "unknown" ? ip.slice(0, 100) : null,
    userAgent: userAgent ? userAgent.slice(0, 500) : null,
  };
}

const id = z.string().guid("That link isn't valid.");
const when = z.coerce.date({ error: wrongType("Pick a date and time.") });

/**
 * A page left open since before an update to the site sends no price with its button. Said as the
 * whole message: that page has no field to put it under.
 */
function assertPriceShown(cents: unknown): void {
  if (typeof cents !== "number") throw new UserFacingError(SEE_THE_PRICE);
}

/** A guest's booking or request, read. */
function parseGuestTrip(raw: unknown) {
  assertPriceShown((raw as { expectedTotalCents?: unknown } | null)?.expectedTotalCents);
  const { termsAgreed: _, ...input } = parseOrThrow(guestTripSchema, raw);
  return input;
}

// ============================================================================
// PAYING (the trip page)
// ============================================================================

/**
 * Opens Stripe Checkout for one of the guest's own trips: the deposit or the
 * full price before the due date, then the balance (rule 8.1). The amount is
 * the money module's, never the browser's: `shownCents`, the one on the button
 * they pressed, only stops a payment whose price has changed since. `agreed`
 * is the terms tick, which the trip page shows until the trip has one. Returns
 * Stripe's page.
 */
export async function startMyCheckout(
  tripId: string,
  option: unknown,
  shownCents: unknown,
  agreed: unknown
): Promise<{ url: string }> {
  assertPriceShown(shownCents);
  const input = parseOrThrow(
    z.object({
      tripId: id,
      option: z.enum(CHECKOUT_OPTIONS),
      shownCents: z.number().int().min(0),
      agreed: z.boolean().optional(),
    }),
    { tripId, option, shownCents, agreed }
  );
  const { user } = await assertMyTrip(input.tripId);
  requireVerifiedEmail(user);
  return startCheckoutFlow(
    {
      tripId: input.tripId,
      option: input.option,
      shownCents: input.shownCents,
      terms: input.agreed === true ? await termsAgreed() : null,
    },
    guestActor(user)
  );
}

// ============================================================================
// BOOKING (the boat page)
// ============================================================================

/**
 * Instant Book (4.4): a hidden trip holds the time while the guest is at
 * Stripe, and becomes a Reserved trip once they've paid. It's paid in full
 * (rule 8.2): the guest isn't offered a deposit. Returns Stripe's page and the
 * trip, whose page the guest comes back to.
 */
export async function startInstantBook(raw: unknown): Promise<{ url: string; tripId: string }> {
  const user = await assertSignedIn("Sign in to book.");
  requireVerifiedEmail(user);
  const input = parseGuestTrip(raw);
  const terms = await termsAgreed();
  return withCodeTry(input.offerCode, () =>
    startInstantBookFlow({ ...input, option: "FULL", terms }, guestActor(user))
  );
}

/** Request to book (rule 5): a Requested trip that staff check with the owner, then quote. */
export async function requestToBook(raw: unknown): Promise<{ tripId: string; number: number }> {
  const user = await assertSignedIn("Sign in to book.");
  requireVerifiedEmail(user);
  const input = parseGuestTrip(raw);
  const terms = await termsAgreed();
  return withCodeTry(input.offerCode, () =>
    runUseCase(tripUseCases.requestToBook, { ...input, terms }, guestActor(user))
  );
}

/** "4 hours", "1 day", "2 weeks". */
function lengthLabel(unit: RateUnit, quantity: number): string {
  const word = unit === "HOUR" ? "hour" : unit === "DAY" ? "day" : "week";
  return `${quantity} ${word}${quantity === 1 ? "" : "s"}`;
}

/** A rate of 0 is no rate (SCHEMA section 10): it's never priced or sold to a guest. */
function priced<R extends { guestPriceCents: number }>(rates: readonly R[]): R[] {
  return rates.filter((r) => r.guestPriceCents > 0);
}

/**
 * The facts of a boat a guest can see, or null (no such boat, or not taking
 * bookings). Its rates are the priced ones only.
 */
async function liveBoatFacts(boatId: string): Promise<BoatRuleFacts | null> {
  if (!id.safeParse(boatId).success) return null;
  const facts = (await getBoatRuleFacts(db, [boatId])).get(boatId);
  return facts && facts.active ? { ...facts, rates: priced(facts.rates) } : null;
}

/**
 * The boat page's booking options: each length the boat books for, priced
 * all in (charter, cleaning and the service fee, rule 4.1), with the rules
 * the time picker follows (zone, operating hours, notice, minimum hours,
 * turnaround). Null when the boat isn't taking bookings.
 *
 * Each length is priced the way a booking of it would be (charterFromRates),
 * so a 7-day rate on a boat with a weekly rate shows the weekly price. Two
 * rates that come to the same length are shown once. Hour rates under the
 * boat's minimum aren't offered (BELOW_MIN_HOURS).
 */
export const getBoatBookingOptions = cache(
  async (boatId: string): Promise<BoatBookingOptions | null> => {
    const facts = await liveBoatFacts(boatId);
    if (!facts) return null;
    const [policy, allRates] = await Promise.all([getPolicy(db), getRates(db, boatId)]);
    const rates = priced(allRates);
    const cleaningFeeCents = facts.cleaningFeeCents ?? 0;
    // Any fixed start works: only the length matters to the rates.
    const start = new Date(Date.UTC(2030, 0, 7, 15));
    const seen = new Set<number>();
    const bookable: BookableRate[] = [];
    for (const rate of rates) {
      const hours = rate.unit === "HOUR" ? rate.quantity : null;
      const days =
        rate.unit === "DAY" ? rate.quantity : rate.unit === "WEEK" ? rate.quantity * 7 : null;
      if (hours !== null && facts.minRentalHours !== null && hours < facts.minRentalHours) continue;
      const lengthMs = hours !== null ? hours * HOUR_MS : (days ?? 0) * DAY_MS;
      if (lengthMs <= 0 || seen.has(lengthMs)) continue;
      const charter = charterFromRates(rates, start, new Date(start.getTime() + lengthMs));
      if (!charter) continue;
      seen.add(lengthMs);
      const charterCents = charter.unitCents * charter.quantity;
      const base = charterCents + cleaningFeeCents;
      const feeCents = serviceFeeCents(base, policy.serviceFeeBps);
      bookable.push({
        rateId: rate.id,
        unit: rate.unit,
        quantity: rate.quantity,
        label: rate.label?.trim() || lengthLabel(rate.unit, rate.quantity),
        hours,
        days,
        charterCents,
        serviceFeeCents: feeCents,
        allInCents: base + feeCents,
        // As checkBoatWindow decides it: Instant Book needs the owner's pay for the length.
        instant: facts.instantBook && (facts.ownerIsHouse || charter.ownerNetPerUnitCents !== null),
      });
    }
    const insured = facts.insuranceExpiry === null || facts.insuranceExpiry.getTime() > Date.now();
    return {
      boatId: facts.boatId,
      timezone: facts.timezone,
      capacity: facts.capacity,
      bookable: facts.regionId !== null && insured && bookable.length > 0,
      turnaroundMinutes: facts.turnaroundMinutes,
      advanceNoticeHours: facts.advanceNoticeHours,
      operatingStartMinute: facts.operatingStartMinute,
      operatingEndMinute: facts.operatingEndMinute,
      cleaningFeeCents,
      rates: bookable,
      fromCents: bookable.length > 0 ? Math.min(...bookable.map((r) => r.allInCents)) : null,
    };
  }
);

const quoteSchema = z
  .object({
    boatId: id,
    startsAt: when,
    endsAt: when,
    guestCount: z.coerce.number().int().min(1, "At least one guest.").max(1000),
    addOns: z
      .array(z.object({ addOnId: id, quantity: z.number().int().min(1).max(100) }))
      .max(30)
      .default([]),
    // Cut, not refused: text too long for a code is answered as one that isn't valid, with the price.
    offerCode: z
      .string()
      .transform((c) => c.trim().slice(0, 40))
      .nullish(),
  })
  .refine((q) => q.endsAt.getTime() > q.startsAt.getTime(), {
    message: "The trip has to end after it starts.",
    path: ["endsAt"],
  });

/** Beside a code that works on a length with no rate: it waits on the trip until staff price it. */
const COMES_OFF_LATER = "It comes off when we send you the price.";

/**
 * The code a price was asked with: the terms to price it with, and what to say about it. One that
 * doesn't work has no terms, so the guest sees the price without it and why.
 */
async function quoteOffer(
  typed: string | null | undefined,
  charterCents: number | null
): Promise<{ terms: OfferTerms | null; offer: QuotedOffer | null }> {
  if (!typed) return { terms: null, offer: null };
  const code = cleanOfferCode(typed);
  const check = await checkMyCode({ code, charterCents });
  if (!check.ok) {
    const { reason, message } = check;
    return { terms: null, offer: { ok: false, code, reason, message } };
  }
  const savesCents = charterCents === null ? 0 : offerCents(check.terms, charterCents);
  const later = charterCents === null ? COMES_OFF_LATER : null;
  const note = [later, check.note].filter(Boolean).join(" ") || null;
  return { terms: check.terms, offer: { ok: true, code: check.terms.code, savesCents, note } };
}

/** The rules only Instant Book adds (5.4): without them a guest can still send a request. */
const INSTANT_BOOK_CODES = new Set(["NOT_INSTANT_BOOK", "NO_RATE", "NO_OWNER_NET"]);

/**
 * The price of one boat for one time, as a guest booking would price it: the
 * boat's rate for the length, its cleaning fee, add-ons it offers at its
 * price, and the one service fee (draftLines, the same lines the trip gets).
 * With the schedule the trip would get today (deposit, due date, how it can
 * be paid), whether the time is free, and the guest-mode rules it breaks.
 * Anyone may ask: it reads nothing private.
 *
 * With a code (offerCode) the answer about it is `offer`, apart from
 * `problems`: a code that doesn't work never stops the booking, and the price
 * is the one without it. Whether it works for this guest is asked of who's
 * signed in; the booking checks it again.
 */
export async function quoteBoatPrice(raw: unknown): Promise<BoatQuote> {
  const input = parseOrThrow(quoteSchema, raw);
  const facts = await liveBoatFacts(input.boatId);
  if (!facts) throw new AccessDenied("That boat isn't taking bookings.", 404);
  const now = new Date();
  const policy = await getPolicy(db);
  const { startsAt, endsAt, guestCount } = input;

  const rules = checkBoatWindow({
    boat: facts,
    tripRegionId: facts.regionId,
    startsAt,
    endsAt,
    guestCount,
    now,
    mode: "guest",
    instantBook: facts.instantBook,
  });
  const problems: RuleViolation[] = rules.filter((v) => !INSTANT_BOOK_CODES.has(v.code));
  const instantBook = facts.instantBook && !rules.some((v) => INSTANT_BOOK_CODES.has(v.code));

  const window = { boatId: facts.boatId, ...busyWindow(startsAt, endsAt, facts.turnaroundMinutes) };
  const [busy, imported] = await Promise.all([
    findBusyConflicts(db, [window], [], now),
    findImportClashes(db, [window]),
  ]);
  const available = busy.length === 0 && imported.length === 0;
  if (!available) {
    problems.push({
      code: "NOT_AVAILABLE",
      message: `${facts.name} isn't available then.`,
      hard: true,
    });
  }

  const charter = charterFromRates(facts.rates, startsAt, endsAt);
  const { terms, offer } = await quoteOffer(
    input.offerCode,
    charter && charter.unitCents * charter.quantity
  );
  const timezone = facts.timezone;
  const base = {
    boatId: facts.boatId,
    startsAt,
    endsAt,
    timezone,
    guestCount,
    available,
    instantBook,
    problems,
    offer,
  };
  if (!charter) {
    return {
      ...base,
      priced: false,
      lines: [],
      totalCents: 0,
    };
  }

  const prices = await getAddOnPrices(
    db,
    input.addOns.map((a) => a.addOnId),
    [facts.boatId]
  );
  const addOns: PriceInput["addOns"] = [];
  for (const pick of input.addOns) {
    const price = prices.get(`${facts.boatId}:${pick.addOnId}`);
    const unitCents = price?.complimentary ? 0 : (price?.priceCents ?? null);
    if (!price || !price.offered || !price.active || unitCents === null) {
      problems.push({
        code: "ADD_ON",
        message: `${price?.name ?? "That add-on"} isn't offered on this boat.`,
        hard: true,
      });
      continue;
    }
    addOns.push({
      tripBoatId: facts.boatId,
      addOnId: price.addOnId,
      label: price.name,
      quantity: pick.quantity,
      unitCents,
      kosCostCents: null,
      vendor: null,
    });
  }
  const lines = draftLines({
    boats: [
      {
        tripBoatId: facts.boatId,
        boatName: facts.name,
        charter: {
          unitCents: charter.unitCents,
          quantity: charter.quantity,
          rateId: charter.rateId,
        },
        cleaningCents: facts.cleaningFeeCents,
      },
    ],
    addOns,
    offer: terms,
    discountCents: 0,
    other: [],
    tax: [],
    serviceFeeBps: policy.serviceFeeBps,
  }).map((l) => ({ kind: l.kind, label: l.label, amountCents: l.unitCents * l.quantity }));
  return { ...base, priced: true, lines, totalCents: tripTotalCents(lines) };
}

/** What refused a booking or a payment, when it was its price or its code; else null. */
export function priceRefusal(error: unknown): RuleViolation | null {
  if (!(error instanceof RuleError)) return null;
  return (
    error.violations.find((v) => v.code === PRICE_CHANGED || v.code.startsWith("OFFER_")) ?? null
  );
}

/**
 * After a booking that was refused for its price or its code: the price as it is now, asked the
 * same way, and what to tell the guest. Null when it was refused for anything else, or the boat
 * can't be priced any more: then the error's own words stand.
 */
export async function requoteBooking(
  raw: unknown,
  error: unknown
): Promise<{ quote: BoatQuote; message: string } | null> {
  const why = priceRefusal(error);
  const input = guestTripSchema.safeParse(raw);
  if (!why || !input.success) return null;
  const { boat, addOns, offerCode } = input.data;
  try {
    const quote = await quoteBoatPrice({ ...boat, addOns, offerCode });
    const price = newPriceWords(quote.priced ? quote.totalCents : null);
    const reason = why.code === PRICE_CHANGED ? "The price changed." : why.message;
    return { quote, message: `${reason} ${price}` };
  } catch (e) {
    if (!(e instanceof UserFacingError)) console.error("[Checkout] Couldn't price again:", e);
    return null;
  }
}

// ============================================================================
// THE OLD SUCCESS PAGE
// ============================================================================

const sessionIdSchema = z
  .string()
  .trim()
  .regex(/^cs_(test|live)_[A-Za-z0-9]+$/, "That checkout link isn't valid.");

/**
 * The old /bookings/payment-success?session_id= page (4.2, source
 * legacy_return): records the payment if Stripe says it's paid, the same path
 * as the webhook, then says which trip it belongs to. It's a public page, so
 * it never carries the receipt: the trip page shows that after sign-in.
 */
export async function verifyLegacyCheckout(sessionId: string): Promise<CheckoutVerification> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  const unknown: CheckoutVerification = { state: "unknown", tripId: null, receipt: null };
  if (!parsed.success) return unknown;
  let outcome: Awaited<ReturnType<typeof fulfillCheckoutFlow>>;
  try {
    outcome = await fulfillCheckoutFlow(parsed.data, "legacy_return");
  } catch (error) {
    console.error("[Checkout] The old success page couldn't read its session:", error);
    return unknown;
  }
  switch (outcome.kind) {
    case "unknown_session":
      return unknown;
    case "open":
      return { state: "open", tripId: outcome.tripId, receipt: null };
    case "expired":
    case "failed":
      return { state: "cancelled", tripId: outcome.tripId, receipt: null };
    case "already":
    case "recorded": {
      const payment = await getPayment(db, outcome.paymentId);
      const state =
        payment?.state === "SUCCEEDED"
          ? "paid"
          : payment?.state === "PROCESSING"
            ? "clearing"
            : "cancelled";
      return { state, tripId: outcome.tripId, receipt: null };
    }
  }
}
