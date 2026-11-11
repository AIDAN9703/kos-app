import { logEvent } from "@/features/history/log";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { textWhen } from "@/features/trips/domain/owner-ask";
import { getOwnerAskFact } from "@/features/trips/queries/owner-asks.reads";
import { getUserName } from "@/features/trips/queries/trips.reads";
import type { TripBoatRow, TripRow } from "@/features/trips/trip.types";
import { lockLinkedBoat } from "@/features/trips/use-cases/answer-owner";
import { adminTripUrl } from "@/features/trips/domain/trip-links";
import { lockTripOfBoat, queueTeamAlert } from "@/features/trips/use-cases/trip-helpers";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";

/**
 * "Problem with this charter? Tell KOS" (PORTALS 9.11): the owner writes
 * what's wrong, from the portal's charter page or the answer link. It's
 * logged on the trip's timeline ("Bayview reported a problem", their words
 * as the note) and the trip's assigned person and the admins get a team
 * alert after commit. Any charter the owner can open, before or after the
 * trip; nothing about the trip changes.
 */

interface ProblemReported {
  eventId: string;
}

async function report(
  ctx: Ctx,
  locked: { trip: TripRow; boat: TripBoatRow },
  message: string,
  from: { via: "PORTAL" | "LINK"; userId: string | null }
): Promise<ProblemReported> {
  const words = message.trim();
  if (!words) {
    throw new RuleError([{ code: "EMPTY_PROBLEM", message: "Write what's wrong first.", hard: true }]);
  }
  const { trip, boat } = locked;
  const f = await getOwnerAskFact(ctx.tx, boat.id);
  if (!f) throw new AccessDenied("That charter isn't there.", 404);
  const owner = ownerShortName(f.ownerName, f.ownerIsHouse);
  const person = from.userId ? await getUserName(ctx.tx, from.userId) : null;
  const ref = formatTripRef(f.tripNumber);
  const when = textWhen(f.startsAt, f.endsAt, f.timezone);

  const eventId = await logEvent(ctx, {
    tripId: trip.id,
    tripBoatId: boat.id,
    type: EVENT_TYPES.OWNER_REPORTED_PROBLEM,
    summary: `${owner} reported a problem`,
    content: words,
    data: { via: from.via },
  });
  queueTeamAlert(ctx, {
    kind: "owner_problem",
    subject: `${owner} reported a problem · ${ref} · ${when.split(",")[0]}`,
    heading: `${owner} reported a problem`,
    lines: [
      { label: "Trip", value: ref },
      { label: "Boat", value: f.boatName },
      { label: "When", value: when },
      { label: "From", value: person ? `${person}, ${owner}` : `${owner}, by the answer link` },
    ],
    note: words,
    link: adminTripUrl(trip.id),
    tripId: trip.id,
  });
  return { eventId };
}

/**
 * From the portal: an Owner or Manager of the owner the charter is with (the
 * trip boat's owner at the time, rule 11.8). Another owner's charter, or one
 * hidden until it's paid, reads as not found.
 */
export const reportCharterProblem: UseCase<{ tripBoatId: string; message: string }, ProblemReported> = async (
  ctx,
  input
) => {
  if (ctx.actor.kind !== "OWNER") throw new AccessDenied("Only the owner can do that.", 403);
  const locked = await lockTripOfBoat(ctx, input.tripBoatId);
  if (locked.boat.ownerAccountId !== ctx.actor.ownerAccountId || locked.trip.hiddenUntilPaid) {
    throw new AccessDenied("That charter isn't there.", 404);
  }
  return report(ctx, locked, input.message, { via: "PORTAL", userId: ctx.actor.userId });
};

/** From the answer link: the token names the charter, checked under the trip's lock. */
export const reportProblemByLink: UseCase<{ token: string; message: string }, ProblemReported> = async (
  ctx,
  input
) => {
  const locked = await lockLinkedBoat(ctx, input.token);
  return report(ctx, locked, input.message, { via: "LINK", userId: null });
};
