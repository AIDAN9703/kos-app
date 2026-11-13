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
import { checkBoatWindow, type BoatRuleFacts } from "@/features/trips/domain/boat-rules";
import { draftLines, type PriceInput } from "@/features/trips/domain/pricing";
import type { BoatBookingOptions, BoatQuote, BookableRate } from "@/features/trips/my-trips.types";
import { getBoatRuleFacts } from "@/features/trips/queries/trip-boats.reads";
import { getAddOnPrices } from "@/features/trips/queries/trip-lines.reads";
import { assertMyTrip } from "@/features/trips/trip-access";
import type { TermsAgreed } from "@/features/trips/trip.types";
import { guestTripSchema, instantBookSchema } from "@/features/trips/trip.validation";
import * as tripUseCases from "@/features/trips/use-cases";
import { localDate } from "@/shared/domain/local-time";
import { CHECKOUT_OPTIONS, type RateUnit } from "@/shared/domain/values";
import { guestActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, parseOrThrow, RuleError, type RuleViolation } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertSignedIn } from "@/shared/lib/utils/auth-utils";
import { getClientIp } from "@/shared/lib/utils/rate-limit";
import {
  balanceDueDate,
  charterFromRates,
  checkoutOptions,
  depositCents,
  serviceFeeCents,
  tripTotalCents,
} from "@/shared/money";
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

const id = z.string().uuid("That link isn't valid.");
const when = z.coerce.date({ invalid_type_error: "Pick a date and time." });

// ============================================================================
// PAYING (the trip page)
// ============================================================================

/**
 * Opens Stripe Checkout for one of the guest's own trips: the deposit or the
 * full price before the due date, then the balance (rule 8.1). The amount is
 * the money module's, never the browser's. `agreed` is the terms tick, which
 * the trip page shows until the trip has one. Returns Stripe's page.
 */
export async function startMyCheckout(
  tripId: string,
  option: unknown,
  agreed: unknown
): Promise<{ url: string }> {
  const input = parseOrThrow(
    z.object({ tripId: id, option: z.enum(CHECKOUT_OPTIONS), agreed: z.boolean().optional() }),
    { tripId, option, agreed }
  );
  const { user } = await assertMyTrip(input.tripId);
  requireVerifiedEmail(user);
  return startCheckoutFlow(
    {
      tripId: input.tripId,
      option: input.option,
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
 * Stripe, and becomes a Reserved trip once they've paid. Returns Stripe's page
 * and the trip, whose page the guest comes back to.
 */
export async function startInstantBook(raw: unknown): Promise<{ url: string; tripId: string }> {
  const user = await assertSignedIn("Sign in to book.");
  requireVerifiedEmail(user);
  const { termsAgreed: _, ...input } = parseOrThrow(instantBookSchema, raw);
  return startInstantBookFlow({ ...input, terms: await termsAgreed() }, guestActor(user));
}

/** Request to book (rule 5): a Requested trip that staff check with the owner, then quote. */
export async function requestToBook(raw: unknown): Promise<{ tripId: string; number: number }> {
  const user = await assertSignedIn("Sign in to book.");
  requireVerifiedEmail(user);
  const { termsAgreed: _, ...input } = parseOrThrow(guestTripSchema, raw);
  return runUseCase(
    tripUseCases.requestToBook,
    { ...input, terms: await termsAgreed() },
    guestActor(user)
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
  })
  .refine((q) => q.endsAt.getTime() > q.startsAt.getTime(), {
    message: "The trip has to end after it starts.",
    path: ["endsAt"],
  });

/** The rules only Instant Book adds (5.4): without them a guest can still send a request. */
const INSTANT_BOOK_CODES = new Set(["NOT_INSTANT_BOOK", "NO_RATE", "NO_OWNER_NET"]);

/**
 * The price of one boat for one time, as a guest booking would price it: the
 * boat's rate for the length, its cleaning fee, add-ons it offers at its
 * price, and the one service fee (draftLines, the same lines the trip gets).
 * With the schedule the trip would get today (deposit, due date, how it can
 * be paid), whether the time is free, and the guest-mode rules it breaks.
 * Anyone may ask: it reads nothing private.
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
  };
  if (!charter) {
    return {
      ...base,
      priced: false,
      lines: [],
      totalCents: 0,
      serviceFeeCents: 0,
      depositCents: 0,
      dueDate: null,
      options: [],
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
    discountCents: 0,
    other: [],
    tax: [],
    serviceFeeBps: policy.serviceFeeBps,
  }).map((l) => ({ kind: l.kind, label: l.label, amountCents: l.unitCents * l.quantity }));
  const totalCents = tripTotalCents(lines);
  const dueDate = balanceDueDate({
    depositBps: policy.depositBps,
    balanceDueDays: policy.balanceDueDays,
    balanceDueOn: null,
    firstStartLocalDate: localDate(startsAt, timezone),
    payLater: false,
  });
  return {
    ...base,
    priced: true,
    lines,
    totalCents,
    serviceFeeCents: lines.find((l) => l.kind === "SERVICE_FEE")?.amountCents ?? 0,
    depositCents: depositCents(totalCents, policy.depositBps),
    dueDate,
    options: checkoutOptions({
      stage: "QUOTED",
      totalCents,
      paidCents: 0,
      depositBps: policy.depositBps,
      dueDate,
      today: localDate(now, timezone),
    }),
  };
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
