import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  not,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  appSettings,
  customers,
  marketingCampaigns,
  messages,
  offerGuests,
  offers,
  payments,
  trips,
  users,
} from "@/database/schema";
import { getCustomer } from "@/features/customers/queries/customers.reads";
import type { TemplateName } from "@/features/messaging/templates";
import { brokerAssignees } from "@/features/pipeline/queries/assignee.reads";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { BOOKED_STAGES, type BookingSource, type TripStage } from "@/shared/domain/values";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { clearingCents, paidCents, receivedCents } from "@/shared/money";
import {
  cleanOfferCode,
  OFFER_CODE,
  offerChangeRefusal,
  offerNote,
  offerProblem,
  offerStatus,
  termsOf,
  tripTakesCodes,
  wasEmailed,
} from "../domain/offer-rules";
import type {
  CheckOfferInput,
  OfferCheck,
  OfferEmails,
  OfferFacts,
  OfferGuest,
  OfferGuestFacts,
  OfferListItem,
  OfferPage,
  OfferRow,
  OfferTerms,
  OfferUse,
  SpentCode,
} from "../offer.types";

/**
 * Offer reads: the facts a code is judged on, and the Offers pages' counts. A use is a trip with
 * the offer (trip.offer_id), counted when it's asked and never stored. The money an offer brought
 * in is offer-results.reads.ts, apart because it reads trip_figures, which nothing that books or
 * prices a trip may. Queries run one after another: `q` may be a transaction.
 */

/** "Used": every trip with the offer but the LOST and CANCELLED. An Instant Book still in checkout is one. */
const usesIt = notInArray(trips.stage, ["LOST", "CANCELLED"]);
/** "Booked": the ones that are Reserved, Confirmed or Completed. */
const bookedIt = inArray(trips.stage, [...BOOKED_STAGES]);
/** An open request, a quote, or a checkout nobody paid yet. */
const NOT_BOOKED_YET: TripStage[] = ["REQUESTED", "QUOTED"];
const notBookedYet = inArray(trips.stage, NOT_BOOKED_YET);

const countWhere = (where: SQL) => sql<number>`count(*) filter (where ${where})`.mapWith(Number);

// ----------------------------------------------------------------------------
// One code's facts
// ----------------------------------------------------------------------------

/** The offer with this code, as typed, or null. */
async function findOfferByCode(q: Queryable, typed: string): Promise<OfferRow | null> {
  const code = cleanOfferCode(typed);
  if (!OFFER_CODE.test(code)) return null;
  const [row] = await q.select().from(offers).where(eq(offers.code, code)).limit(1);
  return row ?? null;
}

/** How many trips have the offer. */
export async function countOfferUses(
  q: Queryable,
  offerId: string
): Promise<{ used: number; booked: number }> {
  const [row] = await q
    .select({ used: countWhere(usesIt), booked: countWhere(bookedIt) })
    .from(trips)
    .where(eq(trips.offerId, offerId));
  return row;
}

/**
 * The uses that stand in this guest's way: the limit's count without this trip, and without their
 * own requests, quotes and checkouts that aren't booked, so an unanswered request never keeps
 * someone from their own code. Everyone else's open trips do count, so two people never both take
 * the last use.
 */
async function countUsesAgainst(
  q: Queryable,
  offerId: string,
  tripId: string | null,
  customerId: string | null
): Promise<number> {
  const [row] = await q
    .select({ used: countWhere(usesIt) })
    .from(trips)
    .where(
      and(
        eq(trips.offerId, offerId),
        tripId === null ? undefined : ne(trips.id, tripId),
        customerId === null ? undefined : not(and(eq(trips.customerId, customerId), notBookedYet)!)
      )
    );
  return row.used;
}

/** A trip in any stage has the offer: its terms are fixed, and it can't be deleted. */
export async function offerIsOnATrip(q: Queryable, offerId: string): Promise<boolean> {
  const rows = await q
    .select({ id: trips.id })
    .from(trips)
    .where(eq(trips.offerId, offerId))
    .limit(1);
  return rows.length > 0;
}

const WELCOME: TemplateName = "guest.welcome";

/**
 * The emails with this offer's code. A send locks the offer's row (claimCampaignSend), so whoever
 * holds it sees every campaign that has claimed it. A welcome email that went out is known by the
 * code in it (its message row keeps what it said): the setting only says what's in it now.
 */
export async function offerEmails(q: Queryable, offerId: string): Promise<OfferEmails> {
  const campaigns = await q
    .select({
      name: marketingCampaigns.name,
      subject: marketingCampaigns.subject,
      status: marketingCampaigns.status,
      scheduledAt: marketingCampaigns.scheduledAt,
      resendBroadcastId: marketingCampaigns.resendBroadcastId,
      updatedAt: marketingCampaigns.updatedAt,
      textDueAt: marketingCampaigns.textDueAt,
      textFinishedAt: marketingCampaigns.textFinishedAt,
    })
    .from(marketingCampaigns)
    .where(eq(marketingCampaigns.offerId, offerId))
    .orderBy(asc(marketingCampaigns.scheduledAt), asc(marketingCampaigns.createdAt));
  const [welcome] = await q
    .select({ onAt: appSettings.welcomeEmailOnAt })
    .from(appSettings)
    .where(eq(appSettings.welcomeOfferId, offerId));
  const sent = await q
    .select({ id: messages.id })
    .from(messages)
    .innerJoin(offers, sql`${offers.code} = ${messages.data} -> 'payload' -> 'offer' ->> 'code'`)
    .where(
      and(
        eq(offers.id, offerId),
        eq(messages.template, WELCOME),
        inArray(messages.status, ["SENDING", "SENT"])
      )
    )
    .limit(1);
  return {
    campaigns,
    welcome: welcome !== undefined,
    welcomeOn: Boolean(welcome?.onAt),
    welcomeSent: sent.length > 0,
  };
}

/**
 * Of these trips, the ones with money on them now: a bank payment still clearing, or a payment not
 * given back in full.
 */
async function tripsWithMoney(q: Queryable, tripIds: string[]): Promise<Set<string>> {
  if (tripIds.length === 0) return new Set();
  const some = await q
    .selectDistinct({ tripId: payments.tripId })
    .from(payments)
    .where(
      and(inArray(payments.tripId, tripIds), inArray(payments.state, ["SUCCEEDED", "PROCESSING"]))
    );
  const facts = await loadTripMoneyFacts(
    q,
    some.map((p) => p.tripId)
  );
  return new Set(
    [...facts].flatMap(([id, f]) => (paidCents(f) > 0 || clearingCents(f.payments) > 0 ? [id] : []))
  );
}

/**
 * The guest's other trip (its number) that used this offer, and the one they booked first, or null.
 * A request or quote with money on it counts as booked too: a bank payment still clearing, or one
 * whose dates were taken before the money landed. It keeps its code and its price, and it's booked
 * with them later.
 */
async function guestsOtherTrips(
  q: Queryable,
  offerId: string,
  customerId: string,
  exceptTripId: string | null
): Promise<{ usedOn: number | null; bookedOn: number | null }> {
  const others = await q
    .select({
      id: trips.id,
      number: trips.number,
      offerId: trips.offerId,
      stage: trips.stage,
      bookedAt: trips.bookedAt,
    })
    .from(trips)
    .where(
      and(
        eq(trips.customerId, customerId),
        exceptTripId === null ? undefined : ne(trips.id, exceptTripId)
      )
    )
    .orderBy(asc(trips.bookedAt), asc(trips.number));
  const withMoney = await tripsWithMoney(
    q,
    others.filter((t) => NOT_BOOKED_YET.includes(t.stage)).map((t) => t.id)
  );
  const used = others.find(
    (t) => t.offerId === offerId && (BOOKED_STAGES.includes(t.stage) || withMoney.has(t.id))
  );
  const booked = others.find((t) => t.bookedAt !== null || withMoney.has(t.id));
  return { usedOn: used?.number ?? null, bookedOn: booked?.number ?? null };
}

/** What the guest has done with this offer and before it. Someone with no customer record yet: nothing. */
async function offerGuestFacts(
  q: Queryable,
  offerId: string,
  { customerId, joins }: NonNullable<CheckOfferInput["guest"]>,
  exceptTripId: string | null
): Promise<OfferGuestFacts> {
  if (customerId === null) return { usedIt: false, bookedBefore: false, picked: false };
  const { usedOn, bookedOn } = await guestsOtherTrips(q, offerId, customerId, exceptTripId);
  const picks = await q
    .select({ customerId: offerGuests.customerId })
    .from(offerGuests)
    .where(
      and(
        eq(offerGuests.offerId, offerId),
        inArray(offerGuests.customerId, joins ? [customerId, joins] : [customerId])
      )
    )
    .limit(1);
  return { usedIt: usedOn !== null, bookedBefore: bookedOn !== null, picked: picks.length > 0 };
}

/** Who a code is for and the trip it's on: what offerFacts gathers for. */
type OfferAsk = Omit<CheckOfferInput, "code">;

/** A guest's own booking on the site: what a code is for when no trip is given. */
const OWN_BOOKING = { id: null, source: "WEBSITE", staffUserId: null } as const;

/**
 * Everything offerProblem decides from. The claim asks it once it holds the offer's row, so the
 * counts below, separate statements, see every use committed before the lock was granted.
 */
export async function offerFacts(
  q: Queryable,
  offer: OfferRow | null,
  ask: OfferAsk
): Promise<OfferFacts> {
  const { guest, charterCents, now } = ask;
  const trip = ask.trip ?? OWN_BOOKING;
  const customer = guest?.customerId ? await getCustomer(q, guest.customerId) : null;
  const assigned = trip.staffUserId === null ? [] : [trip.staffUserId];
  const takesCodes = tripTakesCodes({
    customerBrokerId: customer?.brokerId ?? null,
    assignedToBroker: (await brokerAssignees(q, assigned)).size > 0,
    source: trip.source,
  });
  return {
    offer,
    used:
      offer === null ? 0 : await countUsesAgainst(q, offer.id, trip.id, guest?.customerId ?? null),
    guest:
      guest === null
        ? null
        : offer === null
          ? { usedIt: false, bookedBefore: false, picked: false }
          : await offerGuestFacts(q, offer.id, guest, trip.id),
    takesCodes,
    charterCents,
    now,
  };
}

/**
 * Whether a code works, without taking a use of it: for a price on screen (the public quote, the
 * trip composer, the website's line). It gathers OfferFacts and asks offerProblem, as the claim
 * does, but locks nothing, so only claimOffer's answer counts at booking.
 */
export async function checkOffer(q: Queryable, input: CheckOfferInput): Promise<OfferCheck> {
  const offer = await findOfferByCode(q, input.code);
  const facts = await offerFacts(q, offer, input);
  const problem = offerProblem(facts);
  if (problem !== null) return { ok: false, ...problem };
  return {
    ok: true,
    terms: termsOf(offer!), // no offer is a problem: NOT_VALID
    openTo: offer!.openTo,
    endsAt: offer!.endsAt,
    note: offerNote(offer!, facts.guest),
  };
}

/** The offer to name on the website for this visitor: on, showOnSite, and one they can use. The newest first. */
export async function siteOfferFor(
  q: Queryable,
  ask: Pick<OfferAsk, "guest" | "now">
): Promise<OfferRow | null> {
  const rows = await q
    .select()
    .from(offers)
    .where(
      and(
        eq(offers.showOnSite, true),
        isNull(offers.turnedOffAt),
        lte(offers.startsAt, ask.now),
        or(isNull(offers.endsAt), gte(offers.endsAt, ask.now))
      )
    )
    .orderBy(desc(offers.startsAt), desc(offers.createdAt));
  for (const offer of rows) {
    const facts = await offerFacts(q, offer, { ...ask, charterCents: null });
    if (offerProblem(facts) === null) return offer;
  }
  return null;
}

// ----------------------------------------------------------------------------
// The code on a trip
// ----------------------------------------------------------------------------

/** What the claim and the removal read of a trip whose row the caller holds. */
export interface OfferTrip {
  id: string;
  customerId: string;
  stage: TripStage;
  source: BookingSource;
  staffUserId: string | null;
  offerId: string | null;
  /** Money came in, or a payment is still clearing. Refunded money came in; a corrected entry never did. */
  paid: boolean;
}

export async function getOfferTrip(q: Queryable, tripId: string): Promise<OfferTrip | null> {
  if (!isUuid(tripId)) return null;
  const [trip] = await q
    .select({
      id: trips.id,
      customerId: trips.customerId,
      stage: trips.stage,
      source: trips.source,
      staffUserId: trips.staffUserId,
      offerId: trips.offerId,
    })
    .from(trips)
    .where(eq(trips.id, tripId));
  return trip ? { ...trip, paid: await tripIsPaid(q, tripId) } : null;
}

async function tripIsPaid(q: Queryable, tripId: string): Promise<boolean> {
  const some = await q
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.tripId, tripId), inArray(payments.state, ["SUCCEEDED", "PROCESSING"])))
    .limit(1);
  if (some.length === 0) return false; // every new booking: no need for its money facts
  const facts = (await loadTripMoneyFacts(q, [tripId])).get(tripId);
  return facts !== undefined && (receivedCents(facts) > 0 || clearingCents(facts.payments) > 0);
}

/** The offer on this trip, whatever has become of it since, or null when it has none. */
async function offerOfTrip(q: Queryable, tripId: string): Promise<OfferRow | null> {
  if (!isUuid(tripId)) return null;
  const [row] = await q
    .select({ offer: offers })
    .from(trips)
    .innerJoin(offers, eq(offers.id, trips.offerId))
    .where(eq(trips.id, tripId));
  return row?.offer ?? null;
}

/**
 * The terms of the code on this trip (trip.offer_id), or null when it has none: what every reprice
 * passes to draftLines. Never asks whether the offer still works, so a booked trip keeps its deal
 * after the offer ends or is turned off.
 */
export async function getTripOfferTerms(q: Queryable, tripId: string): Promise<OfferTerms | null> {
  const offer = await offerOfTrip(q, tripId);
  return offer && termsOf(offer);
}

/**
 * The code on this trip when its guest can't have it any more: they've used it on another trip
 * since, or it's for a first booking and they've booked. Asked again before the trip's first money
 * comes in online. Only the guest's rules: the use was counted when the code went on, so the
 * offer's end, its limit and being turned off since don't matter. Null when the code stands, and
 * once the trip is booked or has money on it (offerChangeRefusal): then it keeps its code.
 */
export async function getSpentCode(q: Queryable, tripId: string): Promise<SpentCode | null> {
  const offer = await offerOfTrip(q, tripId);
  const trip = offer === null ? null : await getOfferTrip(q, tripId);
  if (offer === null || trip === null || offerChangeRefusal(trip) !== null) return null;
  const { usedOn, bookedOn } = await guestsOtherTrips(q, offer.id, trip.customerId, trip.id);
  if (usedOn !== null) {
    return { code: offer.code, reason: "ALREADY_USED", tripRef: formatTripRef(usedOn) };
  }
  if (offer.openTo === "FIRST_BOOKING" && bookedOn !== null) {
    return { code: offer.code, reason: "NOT_FIRST_BOOKING", tripRef: formatTripRef(bookedOn) };
  }
  return null;
}

/**
 * How much the code on this trip has been used, this trip included, or null when it has none.
 * Reopening a trip asks it for overLimitNote.
 */
export async function getTripOfferUse(q: Queryable, tripId: string): Promise<OfferUse | null> {
  const offer = await offerOfTrip(q, tripId);
  if (offer === null) return null;
  return { code: offer.code, maxUses: offer.maxUses, ...(await countOfferUses(q, offer.id)) };
}

// ----------------------------------------------------------------------------
// The Offers pages
// ----------------------------------------------------------------------------

/** One offer's page without its money, its trips and its guests, which not everyone may see. */
export type OfferSummary = Omit<OfferPage, "canEdit" | "money" | "trips" | "picked">;

/** Offers with their counts, the newest first. */
async function selectOffers(
  q: Queryable,
  now: Date,
  where?: SQL
): Promise<Omit<OfferSummary, "emailed">[]> {
  const uses = q
    .select({
      offerId: trips.offerId,
      used: countWhere(usesIt).as("offer_used"),
      booked: countWhere(bookedIt).as("offer_booked"),
    })
    .from(trips)
    .where(isNotNull(trips.offerId))
    .groupBy(trips.offerId)
    .as("offer_uses");
  const picks = q
    .select({ offerId: offerGuests.offerId, guests: count().as("offer_guests") })
    .from(offerGuests)
    .groupBy(offerGuests.offerId)
    .as("offer_picks");
  const rows = await q
    .select({
      offer: offers,
      createdByName: users.name,
      onATrip: isNotNull(uses.offerId).mapWith(Boolean),
      used: uses.used,
      booked: uses.booked,
      picked: picks.guests,
    })
    .from(offers)
    .leftJoin(uses, eq(uses.offerId, offers.id))
    .leftJoin(picks, eq(picks.offerId, offers.id))
    .leftJoin(users, eq(users.id, offers.createdByUserId))
    .where(where)
    .orderBy(desc(offers.createdAt), asc(offers.code));
  return rows.map(({ offer: o, ...r }) => {
    const used = r.used ?? 0;
    return {
      id: o.id,
      name: o.name,
      code: o.code,
      percentBps: o.percentBps,
      amountCents: o.amountCents,
      minCharterCents: o.minCharterCents,
      openTo: o.openTo,
      pickedCount: o.openTo === "PICKED" ? (r.picked ?? 0) : 0,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      maxUses: o.maxUses,
      showOnSite: o.showOnSite,
      status: offerStatus(o, used, now),
      used,
      booked: r.booked ?? 0,
      locked: r.onATrip,
      createdAt: o.createdAt,
      createdByName: r.createdByName,
    };
  });
}

/** Every offer, the newest first. */
export async function listOffers(q: Queryable, now: Date): Promise<OfferListItem[]> {
  const all = await selectOffers(q, now);
  return all.map(({ locked: _l, createdAt: _at, createdByName: _by, ...item }) => item);
}

export async function getOfferSummary(
  q: Queryable,
  id: string,
  now: Date
): Promise<OfferSummary | null> {
  if (!isUuid(id)) return null;
  const [offer] = await selectOffers(q, now, eq(offers.id, id));
  if (!offer) return null;
  const emailed = wasEmailed(await offerEmails(q, id));
  return { ...offer, emailed, locked: offer.locked || emailed };
}

/** The guests an offer is for, by name. */
export async function listOfferGuests(q: Queryable, offerId: string): Promise<OfferGuest[]> {
  return q
    .select({ customerId: customers.id, name: customers.name, email: customers.email })
    .from(offerGuests)
    .innerJoin(customers, eq(customers.id, offerGuests.customerId))
    .where(eq(offerGuests.offerId, offerId))
    .orderBy(asc(customers.name), asc(customers.id));
}

/** Of these customers, the ones that exist, and whether each is a broker's client (no code works for them). */
export async function guestsToPick(
  q: Queryable,
  customerIds: readonly string[]
): Promise<{ customerId: string; name: string; brokersClient: boolean }[]> {
  if (customerIds.length === 0) return [];
  const rows = await q
    .select({ customerId: customers.id, name: customers.name, brokerId: customers.brokerId })
    .from(customers)
    .where(inArray(customers.id, [...customerIds]));
  return rows.map(({ brokerId, ...c }) => ({ ...c, brokersClient: brokerId !== null }));
}
