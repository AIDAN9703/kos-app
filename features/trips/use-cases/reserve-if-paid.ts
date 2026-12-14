import { importClashKey } from "@/features/availability/queries/imported-events.reads";
import { holdTripDates } from "@/features/availability/use-cases/hold-trip-dates";
import { releaseTripDates } from "@/features/availability/use-cases/release-trip-dates";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { SlotTakenError } from "@/shared/lib/errors";
import { trySavepoint, type UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import type { ReserveOutcome } from "../trip.types";
import { captainClashesOnTrip } from "./captain-checks";
import { onTripReserved } from "./owner-answer-steps";
import { adminTripUrl } from "../domain/trip-links";
import {
  confirmIfReady,
  moneyNow,
  moveStage,
  queueTeamAlert,
  tripEvent,
  tripRef,
} from "./trip-helpers";

const VIA_LABELS = {
  payment: "paid enough to hold the dates",
  manual_payment: "a recorded payment holds the dates",
  pay_later: "pay later",
} as const;

/**
 * Internal (4.2). REQUESTED or QUOTED with enough paid, or pay later: claims
 * TRIP busy rows in a savepoint and moves to RESERVED, or reports slot_taken.
 *
 * `asOf` is the moment "needed to reserve" is judged at: its region-local date
 * is the `today` given to requiredToReserveCents. recordCheckoutPayment passes
 * the payment row's createdAt (when the checkout was opened), so a deposit
 * offered before the due date still reserves when it settles after it. It
 * defaults to ctx.now; event rows and hold times always use ctx.now.
 *
 * - Booked already → "unchanged"; Lost or Cancelled → "not_open".
 * - Not enough paid, and not on pay later → "not_enough". A trip priced at 0
 *   needs pay later (a comped trip).
 * - The dates were taken (the hold had lapsed): the trip stays Quoted and
 *   paid, its remaining holds are released, a hidden Instant Book trip
 *   becomes visible, and it is logged (trip.slot_taken) and alerted once.
 * - Reserved: hidden_until_paid becomes false. Imported calendars are then
 *   checked; a clash is logged and alerted, never refused (5.3). From
 *   Requested, each captain's other trips are checked too (5.5): a clash is
 *   recorded on the stage change and alerted, never refused.
 * - Every owner's boat that hasn't answered is asked now, and each owner
 *   with a yes is told it's booked (onTripReserved, PORTALS 7.11). Nothing
 *   is recorded on its own: the trip is Confirmed only once the owner's OK
 *   is in (Luke's B21).
 * - Then confirmIfReady, under the same lock: when staff recorded every
 *   boat's owner OK and captain before the money landed, the trip is
 *   Confirmed now (rule 6.3), guest.trip_confirmed goes after commit, and
 *   the outcome is "confirmed". Not with a captain clash flagged above: the
 *   trip stays Reserved (rule 12.2), and assigning another captain confirms it.
 */
export const reserveIfPaid: UseCase<
  { tripId: string; via: "payment" | "manual_payment" | "pay_later"; asOf?: Date },
  ReserveOutcome
> = async (ctx, input) => {
  const trip = await lockTrip(ctx.tx, input.tripId);
  if (trip.stage === "LOST" || trip.stage === "CANCELLED") return "not_open";
  if (trip.stage !== "REQUESTED" && trip.stage !== "QUOTED") return "unchanged";

  const { money } = await moneyNow(ctx, trip.id, input.asOf ?? ctx.now);
  const payLater = trip.payLaterSetAt !== null;
  const required = money.requiredToReserveCents;
  if (!payLater && !(required > 0 && money.paidCents >= required)) return "not_enough";

  const ref = tripRef(trip);
  // A Requested trip's captains become busy for these dates (5.5). Their
  // locks are taken before the busy rows are written, as the edits do.
  const captainClashes = trip.stage === "REQUESTED" ? await captainClashesOnTrip(ctx, trip.id) : [];
  const claim = await trySavepoint(ctx, (sp) =>
    holdTripDates(sp, { tripId: trip.id, kind: "TRIP", expiresAt: null, imports: "flag" })
  );
  if (!claim.ok) {
    if (!(claim.error instanceof SlotTakenError)) throw claim.error;
    await releaseTripDates(ctx, { tripId: trip.id });
    if (trip.hiddenUntilPaid) await updateTrip(ctx.tx, trip.id, { hiddenUntilPaid: false });
    await tripEvent(ctx, trip.id, {
      type: EVENT_TYPES.SLOT_TAKEN,
      summary: "Paid, but the dates were taken: the trip isn't reserved",
      data: {
        via: input.via,
        paidCents: money.paidCents,
        conflicts: claim.error.conflicts.map((c) => ({ ...c })),
      },
    });
    queueTeamAlert(ctx, {
      kind: "slot_taken",
      subject: `${ref}: paid, but the dates were taken`,
      heading: "A paid trip couldn't be reserved",
      lines: [
        { label: "Trip", value: ref },
        { label: "Paid", value: formatCents(money.paidCents) },
        {
          label: "Taken by",
          value: claim.error.conflicts.map((c) => c.tripRef ?? c.kind).join(", ") || null,
        },
      ],
      note: "Move the trip to a free boat or time, or refund it.",
      link: adminTripUrl(trip.id),
      tripId: trip.id,
      dedupeKey: `team:slot_taken:${trip.id}`,
    });
    return "slot_taken";
  }

  await moveStage(ctx, trip, "RESERVED", {
    receivedCents: money.receivedCents,
    patch: { hiddenUntilPaid: false, bookedAt: ctx.now },
    summary: `Reserved: ${VIA_LABELS[input.via]}`,
    // A captain on another trip at the same time is flagged, never refused: the money stands.
    content:
      captainClashes.length > 0 ? captainClashes.map((c) => c.violation.message).join(" ") : null,
    data: {
      via: input.via,
      paidCents: money.paidCents,
      requiredCents: required,
      ...(captainClashes.length > 0
        ? {
            captainClashes: captainClashes.map((c) => ({
              tripBoatId: c.tripBoatId,
              captainUserId: c.captainUserId,
              clashes: c.clashes,
            })),
          }
        : {}),
    },
  });
  for (const c of captainClashes) {
    queueTeamAlert(ctx, {
      kind: "captain_clash",
      subject: `${ref}: ${c.captainName} is on two trips at once`,
      heading: "A reserved trip's captain is on another trip at the same time",
      lines: [
        { label: "Trip", value: ref },
        { label: "Boat", value: c.boatName },
        { label: "Captain", value: c.captainName },
        { label: "Also on", value: c.clashes.map((x) => formatTripRef(x.number)).join(", ") },
      ],
      note: "The trip is reserved, not confirmed. Assign another captain to one of them; a captain assigned on this trip confirms it.",
      link: adminTripUrl(trip.id),
      tripId: trip.id,
      dedupeKey: `team:captain_clash:${c.tripBoatId}:${c.captainUserId}`,
    });
  }

  // holdTripDates writes no events for "flag": the caller flags each clash once
  // (the same event and alert key flagImportClashes uses, so it isn't flagged twice).
  for (const c of claim.value.importClashes) {
    await tripEvent(ctx, trip.id, {
      tripBoatId: c.tripBoatId,
      boatId: c.boatId,
      type: EVENT_TYPES.IMPORT_CLASH,
      summary: `${c.boatName}'s imported calendar has ${c.summary ? `"${c.summary}"` : "an event"} at this trip's time.`,
      data: {
        uid: c.uid,
        summary: c.summary,
        startsAt: c.startsAt.toISOString(),
        endsAt: c.endsAt.toISOString(),
      },
    });
    queueTeamAlert(ctx, {
      kind: "import_clash",
      subject: `${ref}: ${c.boatName} clashes with its imported calendar`,
      heading: "A reserved trip overlaps an imported calendar event",
      lines: [
        { label: "Trip", value: ref },
        { label: "Boat", value: c.boatName },
        { label: "Imported event", value: c.summary ?? "Busy" },
      ],
      note: "The trip is reserved: nothing was refused. Check with the owner which one stands.",
      link: adminTripUrl(trip.id),
      tripId: trip.id,
      dedupeKey: `team:import_clash:${importClashKey(c)}:${c.tripBoatId}`,
    });
  }

  // The owner's OK and the captains may have come first: reserving completes the
  // confirmation, unless a captain is double-booked. Owners still to answer are asked now.
  await onTripReserved(ctx, trip.id);
  if (captainClashes.length === 0 && (await confirmIfReady(ctx, trip.id))) return "confirmed";
  return "reserved";
};
