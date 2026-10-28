import { formatTripRef } from "@/shared/domain/trip-ref";
import type { UseCase } from "@/shared/lib/use-case";
import { needsOwnerYes } from "../domain/owner-ask";
import { getOwnerAskFact, getTripOwnerAskFacts } from "../queries/owner-asks.reads";
import type { GuestTripInput } from "../trip.types";
import { createGuestTrip } from "./new-trip";
import { askOwnerNow } from "./owner-answer-steps";
import { adminTripUrl, emailData, queueGuestMessage, queueTeamAlert } from "./trip-helpers";

/**
 * GUEST. A REQUESTED trip with booked_via REQUEST.
 *
 * The boat's rules are hard for a guest, and a time already busy or booked
 * on another calendar is refused ("not available", 5.3), though nothing is
 * held until staff send the quote. It is priced from the boat's rates when it
 * has one for the length; otherwise staff price it. After commit: the guest's
 * guest.request_received and a team alert.
 *
 * On an Ask boat whose rate has the owner's net, the owner is asked at once
 * and the date held to their deadline (PORTALS 7.2.1); the guest hears by
 * when. With no net, staff set the owner pay first (a Needs you row).
 */
export const requestToBook: UseCase<GuestTripInput, { tripId: string; number: number }> = async (
  ctx,
  input
) => {
  const made = await createGuestTrip(ctx, input, {
    stage: "REQUESTED",
    bookedVia: "REQUEST",
    instantBook: false,
    checkAvailability: true,
  });
  let hearBy: string | null = null;
  for (const f of await getTripOwnerAskFacts(ctx.tx, made.tripId)) {
    if (!needsOwnerYes(f) || f.ownerPayCents === null) continue;
    if ((await askOwnerNow(ctx, f, { holdDates: true, changed: null })) === "ASKED") {
      hearBy = (await getOwnerAskFact(ctx.tx, f.tripBoatId))?.ownerAnswerDueAt?.toISOString() ?? null;
    }
  }
  const data = await emailData(ctx, made.tripId);
  queueGuestMessage(ctx, {
    template: "guest.request_received",
    data: { trip: data, hearBy },
    dedupeKey: `request_received:${made.tripId}`,
    trip: data,
    customerId: made.customer.id,
  });
  const ref = formatTripRef(made.number);
  queueTeamAlert(ctx, {
    kind: "request_to_book",
    subject: `${ref}: a request to book ${made.boat.name}`,
    heading: "A guest asked to book",
    lines: [
      { label: "Trip", value: ref },
      { label: "Guest", value: made.customer.name },
      { label: "Boat", value: made.boat.name },
      { label: "When", value: data.boats[0]?.localWhen ?? null },
      { label: "Guests", value: String(input.boat.guestCount) },
    ],
    note: hearBy
      ? "The owner was asked. Their yes sends the guest the link to pay."
      : made.priced
        ? "Check with the owner, then send the quote."
        : "It has no rate for this length: price it, check with the owner, then send the quote.",
    link: adminTripUrl(made.tripId),
    tripId: made.tripId,
    dedupeKey: `team:request:${made.tripId}`,
  });
  return { tripId: made.tripId, number: made.number };
};
