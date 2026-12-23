import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { NOT_YOUR_CLIENT } from "@/features/customers/domain/guest-box";
import { getCustomer } from "@/features/customers/queries/customers.reads";
import { brokerOf, reachesCustomer } from "@/features/customers/use-cases/broker-clients";
import { findOrCreateCustomer } from "@/features/customers/use-cases/find-or-create-customer";
import { assertInquiryMove } from "@/features/inquiries/domain/inquiry-status";
import { lockInquiry } from "@/features/inquiries/queries/inquiries.writes";
import { assigneeForNew } from "@/features/pipeline/use-cases/assignee";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RULES } from "@/shared/domain/policy";
import { isMarketplace } from "@/shared/domain/values";
import { requireActorCan } from "@/shared/lib/auth/actor";
import {
  AccessDenied,
  assertNoHardViolations,
  ConflictError,
  RuleError,
  type RuleViolation,
} from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { charterFromRates } from "@/shared/money";
import { checkBoatWindow } from "../domain/boat-rules";
import { MARKETPLACE_REFUSED } from "../domain/pricing";
import { insertTripBoat } from "../queries/trip-boats.writes";
import { findTripIdByInquiry } from "../queries/trips.reads";
import { insertTrip } from "../queries/trips.writes";
import type { CreateTripInput } from "../trip.types";
import { priceTrip } from "./price-trip";
import { sendQuote } from "./send-quote";
import { boatsForNewTrip } from "./new-trip";
import { adminTripUrl } from "../domain/trip-links";
import { emailData, queueTeamAlert, requireStaff, tripEvent, tripRef } from "./trip-helpers";

/**
 * STAFF. A new trip, REQUESTED, or quoted straight away when send is given.
 *
 * Needs trip:create (and trip:assign to give it to someone else). The
 * customer is an existing one (a broker's own client) or found/created from
 * the contact details. Who it's assigned to is assigneeForNew's: a broker's
 * client's trip goes to that broker, a lead's to the lead's assignee while
 * they may still have it, any other to whoever creates it unless they give
 * it to an admin. Each boat's
 * rules are checked (5.4: staff warnings can be acknowledged) and all the
 * boats are in one region. The trip snapshots the policy: service fee (none
 * for a marketplace source, which only the team logs unless the lead came
 * from that marketplace), deposit and due days.
 *
 * Pricing: with `price`, priceTrip prices it (boatIndex places boats and
 * add-ons, and offerCode claims a code); without, it's priced from the boats'
 * rates when every boat has one, and otherwise left for staff to price. With
 * `send`, sendQuote sends it in the same transaction. The warnings returned
 * are the ones acknowledged.
 *
 * After commit, a trip a broker added alerts the team (broker_trip), like a
 * website lead, and never the broker.
 */
export const createTrip: UseCase<
  CreateTripInput,
  { tripId: string; number: number; warnings: RuleViolation[] }
> = async (ctx, input) => {
  const userId = requireStaff(ctx, { trip: ["create"] });
  if (input.staffUserId && input.staffUserId !== userId) {
    requireActorCan(
      ctx.actor,
      { trip: ["assign"] },
      "Only an admin can give a trip to someone else."
    );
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
  // Only convertInquiry links an inquiry (it marks it Converted, and its door
  // checks access): the door never passes inquiryId. The lock makes two
  // conversions of one inquiry wait for each other, so the second finds the
  // first's trip instead of failing on the unique trip.inquiry_id.
  const inquiry = input.inquiryId ? await lockInquiry(ctx.tx, input.inquiryId) : null;
  if (inquiry) {
    assertInquiryMove(inquiry.status, "CONVERTED");
    if (await findTripIdByInquiry(ctx.tx, inquiry.id)) {
      throw new ConflictError("That lead already has a trip.");
    }
  }
  if (isMarketplace(input.source) && input.source !== inquiry?.source) {
    requireActorCan(ctx.actor, { trip: ["discount"] }, MARKETPLACE_REFUSED);
  }

  let customerId: string;
  if ("customerId" in input.customer) {
    const picked = input.customer.customerId;
    const reached =
      (await getCustomer(ctx.tx, picked)) !== null &&
      (await reachesCustomer(ctx.tx, ctx.actor, picked));
    // A broker's own lead for a guest who isn't their client now: the team builds it.
    if (!reached && inquiry) throw new AccessDenied(NOT_YOUR_CLIENT);
    if (!reached) {
      throw new RuleError([
        { code: "NO_CUSTOMER", message: "That customer doesn't exist.", hard: true },
      ]);
    }
    customerId = picked;
  } else {
    customerId = (await findOrCreateCustomer(ctx, input.customer)).customerId;
  }
  const assignee = await assigneeForNew(ctx, {
    customerId,
    source: input.source,
    requested: input.staffUserId,
    lead: inquiry ?? undefined,
  });

  const policy = await getPolicy(ctx.tx);
  const text = (s: string | null | undefined) => s?.trim() || null;
  const trip = await insertTrip(ctx.tx, {
    customerId,
    stage: "REQUESTED",
    bookedVia: "STAFF",
    source: input.source,
    inquiryId: input.inquiryId ?? null,
    regionId,
    staffUserId: assignee?.userId ?? null,
    serviceFeeBps: isMarketplace(input.source)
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
      source: input.source,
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
      offerCode: input.price.offerCode,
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
  if (brokerOf(ctx.actor) !== null) {
    const data = await emailData(ctx, trip.id);
    const ref = tripRef(trip);
    const broker = assignee?.name ?? "A broker";
    queueTeamAlert(ctx, {
      kind: "broker_trip",
      subject: `${ref}: a new trip from ${broker}`,
      heading: `New trip from ${broker}`,
      lines: [
        { label: "Trip", value: ref },
        { label: "Guest", value: data.customerName },
        { label: "Email", value: data.customerEmail },
        { label: "Phone", value: data.customerPhone },
        { label: "Boat", value: data.boats.map((b) => b.name).join(", ") },
        { label: "When", value: data.boats[0]?.localWhen ?? null },
        { label: "Guests", value: String(input.boats[0].guestCount) },
      ],
      note: input.send ? "They sent the guest the quote." : "The quote isn't sent yet.",
      link: adminTripUrl(trip.id),
      tripId: trip.id,
      dedupeKey: `team:broker_trip:${trip.id}`,
      madeBy: userId,
    });
  }
  return { tripId: trip.id, number: trip.number, warnings };
};
