import { updateTrip } from "@/features/trips/queries/trips.writes";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { offerChangeRefusal } from "../domain/offer-rules";
import { getOfferTrip, getTripOfferTerms } from "../queries/offers.reads";

/**
 * Takes the code off a trip (trip.offer_id back to null), which gives its use back, and returns
 * the code it had, or null when it had none. The caller has checked who is asking, holds the trip,
 * and writes the lines again without the code before it commits. Throws RuleError
 * (offerChangeRefusal) when the trip is past Quoted or has money on it.
 */
export const removeOffer: UseCase<{ tripId: string }, { code: string } | null> = async (
  ctx,
  input
) => {
  const trip = await getOfferTrip(ctx.tx, input.tripId);
  if (!trip) throw new AccessDenied("That trip doesn't exist.", 404);
  const has = trip.offerId === null ? null : await getTripOfferTerms(ctx.tx, trip.id);
  if (has === null) return null;
  const refusal = offerChangeRefusal(trip);
  if (refusal) throw new RuleError([refusal]);
  await updateTrip(ctx.tx, trip.id, { offerId: null });
  return { code: has.code };
};
