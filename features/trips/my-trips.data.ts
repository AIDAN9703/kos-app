import "server-only";

import { z } from "zod";

import { db } from "@/database/client";
import { findCustomerByUser } from "@/features/customers/queries/customers.reads";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import { lineLabel } from "@/features/messaging/templates/format";
import { getTripOfferTerms } from "@/features/offers/queries/offers.reads";
import { verifyCheckoutFlow, type CheckoutVerification } from "@/features/payments/use-cases";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { BOOKED_STAGES, PAYABLE_STAGES, type TripStage } from "@/shared/domain/values";
import { guestActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertSignedIn } from "@/shared/lib/utils/auth-utils";
import {
  balanceIsClearing,
  payNowOf,
  sumCents,
  tripMoney,
  type TripMoney,
  type TripMoneyFacts,
} from "@/shared/money";
import type { MyTripCard, MyTripVM } from "./my-trips.types";
import { getTripBoats } from "./queries/trip-boats.reads";
import { loadTripMoneyFacts } from "./queries/trip-money.reads";
import { findTripIdByLegacyToken, resolveLegacyId } from "./queries/trips.reads";
import { getGuestTripData, listGuestTrips, type MyTripData } from "./queries/trip-views.reads";
import { assertMyTrip } from "./trip-access";
import { ownerPayLock } from "./domain/owner-ask";
import { getTripOwnerAskFacts } from "./queries/owner-asks.reads";

/**
 * The guest's own trips (/profile/trips): the list, one trip's page, the
 * return from Stripe, and the old links that lead to a trip. Every read is
 * the signed-in guest's: a trip is theirs when its customer is linked to
 * their account, or has their verified email (assertMyTrip links it then).
 */

/** Rule 4.3, said on the trip page and in the trip-details email. */
const GRATUITY_NOTE =
  "Gratuity isn't included in the price. If you'd like to thank the crew, 10–20% is usual, given to them directly after the trip.";

/**
 * Something can be paid now: the schedule offers an option, and no bank
 * debit is still clearing (paying again would pay twice). A hidden Instant
 * Book trip can be paid too: a guest who left Stripe finishes paying from
 * the trip page (its own hold keeps the boat page from booking that time
 * again), and an open checkout for the same option is reused.
 */
function payable(stage: TripStage, money: TripMoney): boolean {
  return PAYABLE_STAGES.includes(stage) && money.options.length > 0 && money.clearingCents === 0;
}

/** Why Pay is locked: a boat's owner said no and nothing is paid yet (ownerPayLock), or null. */
async function ownerLockOf(tripId: string, receivedCents: number): Promise<string | null> {
  return ownerPayLock(await getTripOwnerAskFacts(db, tripId), receivedCents);
}

/**
 * The trip's payments as the guest's list shows them, so the amounts add up
 * to Paid (rule 8.5): what each payment brought in less its corrections (one
 * corrected in full was never received, and isn't listed), clearing ones,
 * refunds (pending ones too, marked), and chargebacks lost.
 */
function paymentList(
  payments: MyTripData["payments"],
  facts: TripMoneyFacts
): Pick<MyTripVM, "payments" | "refunds"> {
  const corrected = (paymentId: string) =>
    sumCents(
      facts.refunds
        .filter(
          (r) => r.paymentId === paymentId && r.kind === "CORRECTION" && r.status === "SUCCEEDED"
        )
        .map((r) => r.amountCents)
    );
  const listed = payments
    .filter((p) => p.state === "SUCCEEDED" || p.state === "PROCESSING")
    .map((p) => ({
      amountCents: p.state === "SUCCEEDED" ? p.amountCents - corrected(p.id) : p.amountCents,
      method: p.method,
      state: p.state,
      receivedAt: p.receivedAt,
    }))
    .filter((p) => p.amountCents > 0);
  const refunds: MyTripVM["refunds"] = [];
  for (const r of facts.refunds) {
    if (r.kind !== "REFUND") continue;
    if (r.status !== "PENDING" && r.status !== "SUCCEEDED") continue;
    refunds.push({
      amountCents: r.amountCents,
      status: r.status,
      refundedAt: r.refundedAt,
      dispute: false,
    });
  }
  for (const d of facts.disputes) {
    if (d.status !== "LOST") continue;
    refunds.push({
      amountCents: d.amountCents,
      status: "SUCCEEDED",
      refundedAt: d.closedAt,
      dispute: true,
    });
  }
  return { payments: listed, refunds };
}

/**
 * The signed-in guest's customer id, or null when they have none yet. A
 * verified email links the customer staff set up for it (rule 2.2); the
 * sign-in hooks normally did that already.
 */
async function myCustomerId(): Promise<string | null> {
  const user = await assertSignedIn("Sign in to see your trips.");
  const mine = await findCustomerByUser(db, user.id);
  if (mine) return mine.id;
  if (!user.emailVerified) return null;
  const linked = await runUseCase(linkCustomerToUser, { userId: user.id }, guestActor(user));
  return linked.customerId;
}

/** The guest's trips with what their cards show, newest start first. Hidden checkouts aren't listed. */
export async function listMyTrips(): Promise<MyTripCard[]> {
  const customerId = await myCustomerId();
  if (!customerId) return [];
  const trips = await listGuestTrips(db, customerId);
  if (trips.length === 0) return [];
  const facts = await loadTripMoneyFacts(
    db,
    trips.map((t) => t.tripId)
  );
  const now = new Date();
  const cards: MyTripCard[] = [];
  for (const trip of trips) {
    // The earliest boat, as listGuestTrips picks the card's start and name.
    const boats = (await getTripBoats(db, trip.tripId)).sort(
      (a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.sortOrder - b.sortOrder
    );
    const first = boats[0] ?? null;
    const f = facts.get(trip.tripId);
    const money = f ? tripMoney(f, localDate(now, trip.timezone)) : null;
    const locked = money ? await ownerLockOf(trip.tripId, money.receivedCents) : null;
    const canPay = money && !locked ? payable(trip.stage, money) : false;
    cards.push({
      ...trip,
      endsAt: first?.endsAt ?? null,
      boatId: first?.boatId ?? null,
      guestCount: first?.guestCount ?? null,
      pickupLocation: first?.pickupLocation ?? null,
      boatCount: boats.length,
      paidCents: money?.paidCents ?? 0,
      canPay,
      payNow: money && canPay ? payNowOf(money.options) : null,
      overdue: money?.overdue ?? false,
      clearing: money ? balanceIsClearing(money) : false,
    });
  }
  return cards;
}

/** One of the guest's trips, for its page. Someone else's id is "not found" (404). */
export async function getMyTrip(id: string): Promise<MyTripVM> {
  const { tripId, customerId } = await assertMyTrip(id);
  const data = await getGuestTripData(db, tripId, customerId);
  if (!data) throw new AccessDenied("That trip doesn't exist.", 404);
  const { trip, timezone } = data;
  const money = tripMoney(data.moneyFacts, localDate(new Date(), timezone));
  const first = data.boats[0] ?? null;
  // Boarding details and parking can hold a gate code: only for a guest who has booked.
  const isBooked = BOOKED_STAGES.includes(trip.stage);
  const payLock = await ownerLockOf(tripId, money.receivedCents);
  const closeReason = trip.stage === "LOST" ? trip.lostReason : trip.cancelReason;
  const code =
    trip.offerId !== null && data.lines.length === 0 ? await getTripOfferTerms(db, trip.id) : null;
  return {
    tripId: trip.id,
    tripRef: formatTripRef(trip.number),
    stage: trip.stage,
    boatName: first?.boatName ?? "",
    image: first?.image ?? null,
    startsAt: first?.startsAt ?? null,
    timezone,
    totalCents: money.totalCents,
    balanceCents: money.balanceCents,
    paymentStatus: money.status,
    dueDate: money.dueDate,
    boats: data.boats.map((b) => ({
      tripBoatId: b.id,
      boatId: b.boatId,
      name: b.boatName,
      image: b.image,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      guestCount: b.guestCount,
      dockInfo: isBooked ? b.dockInfo : null,
      pickupLocation: b.pickupLocation,
      lengthFt: b.lengthFt,
      capacity: b.capacity,
      yearBuilt: b.yearBuilt,
      locationLabel: b.locationLabel,
      parkingInfo: isBooked ? b.parkingInfo : null,
      fuelIncluded: b.fuelIncluded,
      rules: b.rules,
      captain: b.captainUserId
        ? {
            firstName: b.captainFirstName ?? "",
            photo: b.captainPhoto,
            yearsExperience: b.captainYears,
          }
        : null,
    })),
    lines: data.lines
      .filter((l) => l.amountCents !== 0)
      // The guest's wording, as on their emails: "Service fee", and no migration note.
      .map((l) => ({
        kind: l.kind,
        label: lineLabel(l.label),
        amountCents: l.amountCents,
        tripBoatId: l.tripBoatId,
      })),
    waitingCode: code?.code ?? null,
    money,
    overdue: money.overdue,
    // What the guest paid, or is paying by bank: abandoned checkouts aren't payments.
    ...paymentList(data.payments, data.moneyFacts),
    // The open checkout's option, so "Finish paying" reuses its Stripe page.
    openCheckoutOption:
      data.payments.filter((p) => p.state === "PENDING").at(-1)?.checkoutOption ?? null,
    holdExpiresAt: data.holdExpiresAt,
    occasion: trip.occasion,
    guestNotes: trip.guestNotes,
    gratuityNote: GRATUITY_NOTE,
    canPay: !payLock && payable(trip.stage, money),
    termsNeeded: trip.termsAcceptedAt === null,
    payLock: PAYABLE_STAGES.includes(trip.stage) ? payLock : null,
    inCheckout: trip.hiddenUntilPaid,
    closed:
      (trip.stage === "LOST" || trip.stage === "CANCELLED") && trip.closedAt && closeReason
        ? { at: trip.closedAt, reason: closeReason, stage: trip.stage }
        : null,
    confirmedAt: trip.confirmedAt,
  };
}

/** An old proposal or draft link's token → the trip's id, or null. Public: the token is the key. */
export async function resolveLegacyQuoteLink(token: string): Promise<string | null> {
  return findTripIdByLegacyToken(db, token.trim());
}

/**
 * An old /profile/bookings/<id> link's id → the trip's id: a trip id, or an
 * old booking id (now a trip boat's). Null when it's neither. The trip page
 * checks access as usual.
 */
export async function resolveLegacyTripId(id: string): Promise<string | null> {
  const found = await resolveLegacyId(db, id.trim());
  return found?.kind === "trip" ? found.id : null;
}

const sessionIdSchema = z
  .string()
  .trim()
  .regex(/^cs_(test|live)_[A-Za-z0-9]+$/);

/**
 * The trip page's ?paid= return (4.2): records the payment if Stripe says it's
 * paid (the webhook's path; a reload records nothing twice), then says where
 * it stands, with the receipt once it has landed. A session of another trip
 * says nothing about it ("unknown").
 */
export async function returnFromCheckout(
  tripId: string,
  sessionId: string
): Promise<CheckoutVerification> {
  const mine = await assertMyTrip(tripId);
  const unknown: CheckoutVerification = { state: "unknown", tripId: mine.tripId, receipt: null };
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) return unknown;
  let verification: CheckoutVerification;
  try {
    verification = await verifyCheckoutFlow(parsed.data);
  } catch (error) {
    console.error(`[Checkout] Couldn't check the return to trip ${mine.tripId}:`, error);
    return unknown;
  }
  return verification.tripId === mine.tripId ? verification : unknown;
}
