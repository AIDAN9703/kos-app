import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { busyWindow } from "@/features/availability/domain/busy-window";
import { findBusyConflicts } from "@/features/availability/queries/busy-time.reads";
import { findImportClashes } from "@/features/availability/queries/imported-events.reads";
import type { CustomerRow } from "@/features/customers/customer.types";
import { customerForGuest } from "@/features/customers/use-cases/customer-for-guest";
import { phoneCustomerFromAccount } from "@/features/customers/use-cases/phone-customer-from-account";
import { recordConsent } from "@/features/customers/use-cases/record-consent";
import { claimOffer } from "@/features/offers/use-cases/claim-offer";
import { assigneeForNew } from "@/features/pipeline/use-cases/assignee";
import { assertRegionTakesNew } from "@/features/settings/use-cases/region-guard";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RegionId, TripStage } from "@/shared/domain/values";
import {
  AccessDenied,
  assertNoHardViolations,
  RuleError,
  type RuleViolation,
} from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { charterFromRates, sumCents } from "@/shared/money";
import { checkBoatWindow, type BoatRuleFacts } from "../domain/boat-rules";
import { priceChanged } from "../domain/pricing";
import { getBoatRuleFacts } from "../queries/trip-boats.reads";
import { insertTripBoat } from "../queries/trip-boats.writes";
import { insertTrip, recordTermsAccepted } from "../queries/trips.writes";
import type { GuestTripInput, TripBoatInput } from "../trip.types";
import { tripEvent } from "./trip-helpers";
import {
  loadPricingBoats,
  priceBoats,
  resolveAddOns,
  writePricedBoats,
  writePricedLines,
} from "./trip-pricing";

/** What creating a trip shares between staff and guests. Not in the barrel. */

/**
 * The trip's boats and their facts; one region for the whole trip (rule 7.2).
 * A boat in a switched-off region refuses the new trip (REGION_OFF).
 */
export async function boatsForNewTrip(
  ctx: Ctx,
  boats: readonly TripBoatInput[]
): Promise<{ facts: BoatRuleFacts[]; regionId: RegionId | null }> {
  if (boats.length === 0) {
    throw new RuleError([{ code: "NO_BOATS", message: "Pick a boat.", hard: true }]);
  }
  const byId = await getBoatRuleFacts(
    ctx.tx,
    boats.map((b) => b.boatId)
  );
  const facts = boats.map((b) => byId.get(b.boatId));
  if (facts.some((f) => f === undefined)) {
    throw new RuleError([{ code: "NO_BOAT", message: "That boat doesn't exist.", hard: true }]);
  }
  const all = facts as BoatRuleFacts[];
  await assertRegionTakesNew(
    ctx.tx,
    all.map((f) => f.regionId),
    "trips",
    ctx.actor.kind === "STAFF" ? "staff" : "public"
  );
  return { facts: all, regionId: all.find((f) => f.regionId !== null)?.regionId ?? null };
}

/**
 * What a guest booking checks and creates, shared by request to book and
 * Instant Book: the guest's customer (with the phone they gave to book, when
 * it had none), the boat's rules in guest mode (every
 * broken rule is hard), the trip and its one boat, SMS consent when given,
 * the guest's "I agree to the Terms" (recordTermsAccepted), and the lines
 * priced from the boat's rates with the guest's add-ons (only ones the boat
 * offers, at its price). Owner pay comes from the rate's net.
 *
 * A code (offerCode) is claimed in this transaction, against the charter from
 * the rates; on a length with no rate it stays on the trip as a claim, and its
 * line comes when staff price it. A code that doesn't work, or a total that
 * isn't the one the guest was shown (expectedTotalCents), refuses the booking:
 * nothing is written, and the page shows the new price (requoteBooking).
 *
 * A broker's client's trip goes to their broker (assigneeForNew: the guest is
 * matched by their own login); any other is Unassigned.
 */
export async function createGuestTrip(
  ctx: Ctx,
  input: GuestTripInput,
  o: {
    stage: Extract<TripStage, "REQUESTED" | "QUOTED">;
    bookedVia: "REQUEST" | "INSTANT_BOOK";
    instantBook: boolean;
    /** Refuse a slot already busy or booked elsewhere (request to book: no hold is written). */
    checkAvailability: boolean;
  }
): Promise<{
  tripId: string;
  number: number;
  tripBoatId: string;
  customer: CustomerRow;
  boat: BoatRuleFacts;
  priced: boolean;
  /** The code on it, as the offer spells it; null without one. */
  offerCode: string | null;
}> {
  if (ctx.actor.kind !== "GUEST") throw new AccessDenied("Sign in to book.", 401);
  const userId = ctx.actor.userId;
  // The phone the booking page asked for reaches the record the team and the crew read.
  const customer = await phoneCustomerFromAccount(ctx, {
    userId,
    customer: await customerForGuest(ctx, { userId }),
  });
  const { facts, regionId } = await boatsForNewTrip(ctx, [input.boat]);
  const boat = facts[0];
  const { startsAt, endsAt, guestCount } = input.boat;
  const v: RuleViolation[] = checkBoatWindow({
    boat,
    tripRegionId: regionId,
    startsAt,
    endsAt,
    guestCount,
    now: ctx.now,
    mode: "guest",
    instantBook: o.instantBook,
  });
  if (o.checkAvailability && endsAt > startsAt) {
    const window = { boatId: boat.boatId, ...busyWindow(startsAt, endsAt, boat.turnaroundMinutes) };
    const busy = await findBusyConflicts(ctx.tx, [window], [], ctx.now);
    const imported = await findImportClashes(ctx.tx, [window]);
    if (busy.length > 0 || imported.length > 0) {
      v.push({ code: "NOT_AVAILABLE", message: `${boat.name} isn't available then.`, hard: true });
    }
  }
  assertNoHardViolations(v, false);

  const policy = await getPolicy(ctx.tx);
  const assignee = await assigneeForNew(ctx, {
    customerId: customer.id,
    source: "WEBSITE",
    matchedBy: "USER",
  });
  const trip = await insertTrip(ctx.tx, {
    customerId: customer.id,
    stage: o.stage,
    bookedVia: o.bookedVia,
    source: "WEBSITE",
    regionId,
    staffUserId: assignee?.userId ?? null,
    serviceFeeBps: policy.serviceFeeBps,
    depositBps: policy.depositBps,
    balanceDueDays: policy.balanceDueDays,
    hiddenUntilPaid: o.bookedVia === "INSTANT_BOOK",
    occasion: input.occasion?.trim() || null,
    guestNotes: input.guestNotes?.trim() || null,
    createdByUserId: userId,
  });
  await recordTermsAccepted(ctx.tx, trip.id, { ...input.terms, at: ctx.now, userId });
  const { id: tripBoatId } = await insertTripBoat(ctx.tx, {
    tripId: trip.id,
    boatId: boat.boatId,
    ownerAccountId: boat.ownerAccountId,
    startsAt,
    endsAt,
    guestCount,
    pickupLocation: input.boat.pickupLocation?.trim() || null,
    sortOrder: 0,
  });
  if (input.smsConsent) {
    await recordConsent(ctx, {
      customerId: customer.id,
      kind: "SMS",
      given: true,
      source: o.instantBook ? "instant_book" : "request_to_book",
    });
  }
  // The offer is locked after the trip and its boat, and before any payment (lock order).
  const charter = charterFromRates(boat.rates, startsAt, endsAt);
  const offer = input.offerCode
    ? await claimOffer(ctx, {
        tripId: trip.id,
        code: input.offerCode,
        charterCents: charter && charter.unitCents * charter.quantity,
      })
    : null;
  const withCode = offer ? ` with ${offer.code}` : "";
  await tripEvent(ctx, trip.id, {
    customerId: customer.id,
    type: EVENT_TYPES.TRIP_CREATED,
    summary: `${o.instantBook ? "Instant Book started" : "Request to book"}: ${boat.name}${withCode}`,
    after: {
      stage: o.stage,
      bookedVia: o.bookedVia,
      boatId: boat.boatId,
      startsAt,
      endsAt,
      guestCount,
    },
  });

  if (charter === null) {
    assertNoHardViolations(priceChanged(input.expectedTotalCents, null), false);
  } else {
    const boats = await loadPricingBoats(ctx, trip.id);
    const addOns = await resolveAddOns(
      ctx,
      input.addOns.map((a) => ({ tripBoatId, addOnId: a.addOnId, quantity: a.quantity })),
      boats,
      "guest"
    );
    const result = priceBoats(
      boats,
      [],
      { boats: [{ tripBoatId, useRate: true }], addOns, offer, discountCents: 0, other: [] },
      policy.serviceFeeBps
    );
    const totalCents = sumCents(result.lines.map((l) => l.unitCents * l.quantity));
    assertNoHardViolations(priceChanged(input.expectedTotalCents, totalCents), false);
    await writePricedLines(ctx, { id: trip.id, stage: o.stage }, result.lines, {
      summary: "Priced from the boat's rates",
      offer: offer && { added: offer.code, removed: null },
      keepCheckouts: true,
    });
    await writePricedBoats(ctx, boats, result.boats, "priced from rates");
  }
  return {
    tripId: trip.id,
    number: trip.number,
    tripBoatId,
    customer,
    boat,
    priced: charter !== null,
    offerCode: offer?.code ?? null,
  };
}
