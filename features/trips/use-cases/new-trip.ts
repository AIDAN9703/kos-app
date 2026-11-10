import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { busyWindow } from "@/features/availability/domain/busy-window";
import { findBusyConflicts } from "@/features/availability/queries/busy-time.reads";
import { findImportClashes } from "@/features/availability/queries/imported-events.reads";
import type { CustomerRow } from "@/features/customers/customer.types";
import { customerForGuest } from "@/features/customers/use-cases/customer-for-guest";
import { recordConsent } from "@/features/customers/use-cases/record-consent";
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
import { charterFromRates } from "@/shared/money";
import { checkBoatWindow, type BoatRuleFacts } from "../domain/boat-rules";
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
 * Instant Book: the guest's customer, the boat's rules in guest mode (every
 * broken rule is hard), the trip and its one boat, SMS consent when given,
 * the guest's "I agree to the Terms" (recordTermsAccepted), and the lines
 * priced from the boat's rates with the guest's add-ons (only ones the boat
 * offers, at its price). Owner pay comes from the rate's net.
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
}> {
  if (ctx.actor.kind !== "GUEST") throw new AccessDenied("Sign in to book.", 401);
  const userId = ctx.actor.userId;
  const customer = await customerForGuest(ctx, { userId });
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
    channel: "WEBSITE",
    matchedBy: "USER",
  });
  const trip = await insertTrip(ctx.tx, {
    customerId: customer.id,
    stage: o.stage,
    bookedVia: o.bookedVia,
    channel: "WEBSITE",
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
  await tripEvent(ctx, trip.id, {
    customerId: customer.id,
    type: EVENT_TYPES.TRIP_CREATED,
    summary: o.instantBook ? `Instant Book started: ${boat.name}` : `Request to book: ${boat.name}`,
    after: {
      stage: o.stage,
      bookedVia: o.bookedVia,
      boatId: boat.boatId,
      startsAt,
      endsAt,
      guestCount,
    },
  });

  const priced = charterFromRates(boat.rates, startsAt, endsAt) !== null;
  if (priced) {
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
      { boats: [{ tripBoatId, useRate: true }], addOns, discountCents: 0, other: [] },
      policy.serviceFeeBps
    );
    await writePricedLines(ctx, { id: trip.id, stage: o.stage }, result.lines, {
      summary: "Priced from the boat's rates",
      keepCheckouts: true,
    });
    await writePricedBoats(ctx, boats, result.boats, "priced from rates");
  }
  return { tripId: trip.id, number: trip.number, tripBoatId, customer, boat, priced };
}
