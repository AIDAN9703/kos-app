import { formatTripRef } from "@/shared/domain/trip-ref";
import type { UseCase } from "@/shared/lib/use-case";
import { needsOwnerYes, ownerAskable } from "../domain/owner-ask";
import { getOwnerAskFact, getTripOwnerAskFacts } from "../queries/owner-asks.reads";
import type { GuestTripInput } from "../trip.types";
import { createGuestTrip } from "./new-trip";
import { askOwnerNow } from "./owner-answer-steps";
import { adminTripUrl } from "../domain/trip-links";
import { emailData, queueGuestMessage, queueTeamAlert } from "./trip-helpers";

/**
 * GUEST. A REQUESTED trip with booked_via REQUEST.
 *
 * The boat's rules are hard for a guest, and a time already busy or booked
 * on another calendar is refused ("not available", 5.3), though nothing is
 * held until staff send the quote. It is priced from the boat's rates when it
 * has one for the length, with the guest's code taken off; otherwise staff
 * price it, and the code waits on the trip (createGuestTrip). After commit:
 * the guest's guest.request_received and a team alert.
 *
 * Every new request goes to the owner at once (Luke's B33, PORTALS 7.2.1),
 * even before their pay is set ("You'd earn" is left out until it is), and
 * the date is held to their deadline; the guest hears by when. A KOS fleet
 * boat's owner isn't set up, so staff call them.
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
    if (!needsOwnerYes(f) || !ownerAskable(f)) continue;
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
      { label: "Code", value: made.offerCode },
    ],
    note: hearBy
      ? made.priced
        ? "The owner was asked. Their yes sends the guest the link to pay, or send the quote sooner."
        : "The owner was asked. It has no rate for this length: price it, then send the quote."
      : made.priced
        ? "Call the owner, record their OK, then send the quote."
        : "It has no rate for this length: price it, call the owner, then send the quote.",
    link: adminTripUrl(made.tripId),
    tripId: made.tripId,
    dedupeKey: `team:request:${made.tripId}`,
  });
  return { tripId: made.tripId, number: made.number };
};
