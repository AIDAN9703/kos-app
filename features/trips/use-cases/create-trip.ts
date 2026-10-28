import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { getCustomer } from "@/features/customers/queries/customers.reads";
import { findOrCreateCustomer } from "@/features/customers/use-cases/find-or-create-customer";
import { assertInquiryMove } from "@/features/inquiries/domain/inquiry-status";
import { lockInquiry } from "@/features/inquiries/queries/inquiries.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RULES } from "@/shared/domain/policy";
import { MARKETPLACE_CHANNELS, type Channel } from "@/shared/domain/values";
import { requireActorCan } from "@/shared/lib/auth/actor";
import {
  assertNoHardViolations,
  ConflictError,
  RuleError,
  type RuleViolation,
} from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { charterFromRates } from "@/shared/money";
import { checkBoatWindow } from "../domain/boat-rules";
import { insertTripBoat } from "../queries/trip-boats.writes";
import { findTripIdByInquiry, getStaffUser } from "../queries/trips.reads";
import { insertTrip } from "../queries/trips.writes";
import type { CreateTripInput } from "../trip.types";
import { priceTrip } from "./price-trip";
import { sendQuote } from "./send-quote";
import { boatsForNewTrip } from "./new-trip";
import { requireStaff, tripEvent } from "./trip-helpers";

const isMarketplace = (c: Channel) => (MARKETPLACE_CHANNELS as readonly Channel[]).includes(c);

/**
 * STAFF. A new trip, REQUESTED, or quoted straight away when send is given.
 *
 * Needs trip:create (and trip:assign to give it to someone else). The
 * customer is an existing one or found/created from the contact details. Each
 * boat's rules are checked (5.4: staff warnings can be acknowledged) and all
 * the boats are in one region. The trip snapshots the policy: service fee
 * (none for a marketplace channel), deposit and due days.
 *
 * Pricing: with `price`, priceTrip prices it (boatIndex places boats and
 * add-ons); without, it's priced from the boats' rates when every boat has
 * one, and otherwise left for staff to price. With `send`, sendQuote sends it
 * in the same transaction. The warnings returned are the ones acknowledged.
 */
export const createTrip: UseCase<
  CreateTripInput,
  { tripId: string; number: number; warnings: RuleViolation[] }
> = async (ctx, input) => {
  const userId = requireStaff(ctx, { trip: ["create"] });
  const staffUserId = input.staffUserId ?? userId;
  if (staffUserId !== userId) {
    requireActorCan(
      ctx.actor,
      { trip: ["assign"] },
      "Only an admin can give a trip to someone else."
    );
    if (!(await getStaffUser(ctx.tx, staffUserId))) {
      throw new RuleError([
        { code: "NOT_STAFF", message: "Trips go to an admin or a broker.", hard: true },
      ]);
    }
  }
  const { facts, regionId } = await boatsForNewTrip(ctx, input.boats);
  const v: RuleViolation[] = input.boats.flatMap((b, i) =>
    checkBoatWindow({
      boat: facts[i],
      tripRegionId: regionId,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      guestCount: b.guestCount,
      now: ctx.now,
      mode: "staff",
      instantBook: false,
    })
  );
  assertNoHardViolations(v, input.acknowledgeWarnings ?? false);
  if (input.inquiryId) {
    // Only convertInquiry links an inquiry (it marks it Converted, and its
    // door checks access): the door never passes inquiryId. The lock makes
    // two conversions of one inquiry wait for each other, so the second finds
    // the first's trip instead of failing on the unique trip.inquiry_id.
    const inquiry = await lockInquiry(ctx.tx, input.inquiryId);
    assertInquiryMove(inquiry.status, "CONVERTED");
    if (await findTripIdByInquiry(ctx.tx, inquiry.id)) {
      throw new ConflictError("That lead already has a trip.");
    }
  }

  let customerId: string;
  if ("customerId" in input.customer) {
    if (!(await getCustomer(ctx.tx, input.customer.customerId))) {
      throw new RuleError([
        { code: "NO_CUSTOMER", message: "That customer doesn't exist.", hard: true },
      ]);
    }
    customerId = input.customer.customerId;
  } else {
    customerId = (await findOrCreateCustomer(ctx, input.customer)).customerId;
  }

  const policy = await getPolicy(ctx.tx);
  const text = (s: string | null | undefined) => s?.trim() || null;
  const trip = await insertTrip(ctx.tx, {
    customerId,
    stage: "REQUESTED",
    bookedVia: "STAFF",
    channel: input.channel,
    inquiryId: input.inquiryId ?? null,
    regionId,
    staffUserId,
    broughtByBrokerId: input.broughtByBrokerId ?? null,
    serviceFeeBps: isMarketplace(input.channel)
      ? RULES.marketplaceServiceFeeBps
      : policy.serviceFeeBps,
    depositBps: policy.depositBps,
    balanceDueDays: policy.balanceDueDays,
    occasion: text(input.occasion),
    guestNotes: text(input.guestNotes),
    staffNotes: text(input.staffNotes),
    createdByUserId: userId,
  });
  const tripBoatIds: string[] = [];
  for (const [i, b] of input.boats.entries()) {
    const { id } = await insertTripBoat(ctx.tx, {
      tripId: trip.id,
      boatId: b.boatId,
      ownerAccountId: facts[i].ownerAccountId,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      guestCount: b.guestCount,
      pickupLocation: text(b.pickupLocation),
      sortOrder: i,
    });
    tripBoatIds.push(id);
  }
  await tripEvent(ctx, trip.id, {
    customerId,
    inquiryId: input.inquiryId ?? undefined,
    type: EVENT_TYPES.TRIP_CREATED,
    summary: `Trip created (${input.boats.length === 1 ? facts[0].name : `${input.boats.length} boats`})`,
    after: {
      stage: "REQUESTED",
      channel: input.channel,
      boats: input.boats.map((b, i) => ({
        tripBoatId: tripBoatIds[i],
        boatId: b.boatId,
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        guestCount: b.guestCount,
      })),
    },
    data: { warnings: v.map((x) => x.code) },
  });

  const warnings = v.filter((x) => !x.hard);
  const boatIdAt = (index: number | undefined) => {
    if (index === undefined) return null;
    const id = tripBoatIds[index];
    if (id === undefined) {
      throw new RuleError([
        { code: "NO_BOAT", message: "An add-on is on a boat not on this trip.", hard: true },
      ]);
    }
    return id;
  };
  if (input.price) {
    const priced = await priceTrip(ctx, {
      tripId: trip.id,
      boats: (input.price.boats ?? []).map(({ boatIndex, ...b }) => ({
        ...b,
        tripBoatId: boatIdAt(boatIndex)!,
      })),
      addOns: input.price.addOns.map((a) => ({
        ...a,
        tripBoatId: a.tripBoatId ?? boatIdAt(a.boatIndex),
      })),
      discountCents: input.price.discountCents,
      other: input.price.other?.map((o) => ({ ...o })),
      notifyGuest: false,
      acknowledgeWarnings: input.price.acknowledgeWarnings ?? input.acknowledgeWarnings,
    });
    warnings.push(...priced.warnings);
  } else if (input.boats.every((b, i) => charterFromRates(facts[i].rates, b.startsAt, b.endsAt))) {
    const priced = await priceTrip(ctx, { tripId: trip.id, boats: [], addOns: [] });
    warnings.push(...priced.warnings);
  }
  if (input.send) {
    await sendQuote(ctx, {
      tripId: trip.id,
      email: input.send.email,
      sms: input.send.sms,
      holdHours: input.send.holdHours,
      acknowledgeWarnings: input.acknowledgeWarnings,
      ownerOk: input.ownerOk,
    });
  }
  return { tripId: trip.id, number: trip.number, warnings };
};
