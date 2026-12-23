import { updateTrip } from "@/features/trips/queries/trips.writes";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import {
  cleanOfferCode,
  offerChangeRefusal,
  offerProblem,
  offerViolation,
  staffProblemWords,
  termsOf,
} from "../domain/offer-rules";
import type { ClaimOfferInput, OfferTerms } from "../offer.types";
import { getOfferTrip, getTripOfferTerms, offerFacts } from "../queries/offers.reads";
import { lockOfferByCode } from "../queries/offers.writes";

/**
 * Puts a code on a trip (trip.offer_id) and returns its terms, inside the caller's transaction:
 * the caller has checked who is asking, holds the trip, and writes the lines with the terms
 * (draftLines) before it commits. A different code already on the trip is replaced. The same one
 * is kept as it is, unchecked: a form that sends it back on a reprice doesn't lose it because the
 * offer has ended since.
 *
 * Locks the offer by its code, then counts its uses in a second statement, so two people never
 * both take the last one. Lock order: trip, its boats, the offer, then payments. A new booking
 * claims before it holds its dates (busy_time). A change to a trip that already has the code (a
 * boat added, swapped or moved) writes its line after the dates, without this lock and without
 * waiting for it (offers.writes says why).
 * Throws RuleError (offerViolation) when offerProblem finds something, in the guest's words or in
 * the staff's, and offerChangeRefusal's when the trip is past Quoted or has money on it.
 */
export const claimOffer: UseCase<ClaimOfferInput, OfferTerms> = async (ctx, input) => {
  const trip = await getOfferTrip(ctx.tx, input.tripId);
  if (!trip) throw new AccessDenied("That trip doesn't exist.", 404);
  const has = trip.offerId === null ? null : await getTripOfferTerms(ctx.tx, trip.id);
  if (has !== null && has.code === cleanOfferCode(input.code)) return has;
  const refusal = offerChangeRefusal(trip);
  if (refusal) throw new RuleError([refusal]);

  // Once the lock is ours, every claim and edit before it has committed. The counts are their own
  // statements, after it, so they see those (READ COMMITTED takes a new snapshot per statement).
  const offer = await lockOfferByCode(ctx.tx, input.code);
  const facts = await offerFacts(ctx.tx, offer, {
    guest: { customerId: trip.customerId },
    trip,
    charterCents: input.charterCents,
    now: ctx.now,
  });
  const problem = offerProblem(facts);
  if (problem) {
    const words =
      ctx.actor.kind === "GUEST" ? problem.message : staffProblemWords(problem, "this guest");
    throw new RuleError([offerViolation(problem, words)]);
  }

  const terms = termsOf(offer!); // no offer is a problem: NOT_VALID
  await updateTrip(ctx.tx, trip.id, { offerId: terms.offerId });
  return terms;
};
