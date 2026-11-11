import { logEvent } from "@/features/history/log";
import { hasTripEventWith } from "@/features/history/queries/events.reads";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { setOwnerSmsConsent } from "@/features/owner-accounts/queries/owner-accounts.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import {
  OPEN_STAGES,
  type OwnerDeclineReason,
  type StaffAnswerVia,
} from "@/shared/domain/values";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { ownerAnswerState, textWhen } from "../domain/owner-ask";
import { tripBoatIdOfToken } from "../domain/owner-link";
import { ownerLinkSeed, ownerLinkValid } from "../owner-link";
import { ownerKeys } from "../owner-messages";
import { getOwnerAskFact } from "../queries/owner-asks.reads";
import type { TripBoatRow, TripRow } from "../trip.types";
import {
  alreadyAnswered,
  askOwnerNow,
  recordNo,
  recordYes,
  type Answerer,
  type AnswerOutcome,
} from "./owner-answer-steps";
import { quoteTrip } from "./send-quote";
import { adminTripUrl } from "../domain/trip-links";
import {
  assertOnTrip,
  assertOpenTrip,
  lockTripOfBoat,
  queueTeamAlert,
  requireStaff,
} from "./trip-helpers";

export type { AnswerOutcome } from "./owner-answer-steps";

/**
 * The owner's answer (PORTALS 7.6–7.8), by every path: the link (/o/[token],
 * no login), the owner portal, and staff answering for the owner by phone or
 * text. They share one core, so Answer for the owner and the owner's own yes
 * do the same thing.
 */

/** Yes, or no with its reason; "Block these dates" defaults on for the first three reasons. */
type OwnerAnswer =
  | { answer: "YES" }
  | { answer: "NO"; reason: OwnerDeclineReason; blockDates?: boolean };

/** The quote an owner's yes sends on its own (7.6). */
const autoQuote = (ctx: Ctx, tripId: string) =>
  quoteTrip(ctx, { tripId, email: true, sms: true, auto: true });

/** An owner's answer may land only on an open trip's boat that hasn't started. */
function closed(trip: TripRow, boat: TripBoatRow, now: Date): boolean {
  return (
    !OPEN_STAGES.includes(trip.stage) ||
    trip.hiddenUntilPaid ||
    boat.removedAt !== null ||
    boat.startsAt.getTime() <= now.getTime()
  );
}

async function ownerAnswers(
  ctx: Ctx,
  trip: TripRow,
  boat: TripBoatRow,
  who: Answerer,
  a: OwnerAnswer
): Promise<AnswerOutcome> {
  if (closed(trip, boat, ctx.now)) return { outcome: "CLOSED" };
  const same = await alreadyAnswered(ctx, boat, a.answer);
  if (same) return same;
  return a.answer === "YES"
    ? recordYes(ctx, trip, boat, who, autoQuote)
    : recordNo(ctx, trip, boat, who, a);
}

/**
 * LINK: the owner answers from /o/[token]. No session: the token is checked
 * again under the trip's lock, against the trip boat as it is now, so a link
 * from an older ask (or from before a swap or an owner move) is refused as
 * not found. It works until the boat's start, so a late yes is possible.
 */
export const answerByLink: UseCase<{ token: string } & OwnerAnswer, AnswerOutcome> = async (
  ctx,
  input
) => {
  const { trip, boat } = await lockLinkedBoat(ctx, input.token);
  return ownerAnswers(ctx, trip, boat, { via: "LINK", userId: null }, input);
};

/** The trip boat a link names, locked, once its token is checked against it as it is now. */
export async function lockLinkedBoat(ctx: Ctx, token: string) {
  if (ctx.actor.kind !== "SYSTEM") throw new AccessDenied("Only the answer link can do that.", 403);
  const tripBoatId = tripBoatIdOfToken(token);
  if (!tripBoatId) throw new AccessDenied("That link doesn't work any more.", 404);
  const locked = await lockTripOfBoat(ctx, tripBoatId);
  if (!ownerLinkValid(token, ownerLinkSeed(locked.boat))) {
    throw new AccessDenied("That link doesn't work any more.", 404);
  }
  return locked;
}

/**
 * PORTAL: a signed-in Owner or Manager answers from Overview or the charter
 * page (managers may: confirming involves no money, 4.3). The boat must be
 * theirs: another owner's reads as not found.
 */
export const answerInPortal: UseCase<{ tripBoatId: string } & OwnerAnswer, AnswerOutcome> = async (
  ctx,
  input
) => {
  if (ctx.actor.kind !== "OWNER") throw new AccessDenied("Only the owner can do that.", 403);
  const { trip, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  if (boat.ownerAccountId !== ctx.actor.ownerAccountId) {
    throw new AccessDenied("That charter isn't there.", 404);
  }
  return ownerAnswers(ctx, trip, boat, { via: "PORTAL", userId: ctx.actor.userId }, input);
};

/**
 * PHONE or TEXT: Answer for the owner (2.2). The team (trip:confirm)
 * records the yes or the no the owner gave them; the owner gets an
 * email saying what was recorded. On a closed trip it's refused, as before.
 * A yes recorded again updates it.
 */
export const answerForOwner: UseCase<
  { tripBoatId: string; via: StaffAnswerVia; note?: string | null } & OwnerAnswer,
  AnswerOutcome
> = async (ctx, input) => {
  const userId = requireStaff(ctx, { trip: ["confirm"] });
  const { trip, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  assertOpenTrip(trip);
  assertOnTrip(trip, boat);
  const who: Answerer = { via: input.via, userId, note: input.note };
  return input.answer === "YES"
    ? recordYes(ctx, trip, boat, who, autoQuote)
    : recordNo(ctx, trip, boat, who, input);
};

/**
 * Ask again (7.2.4): a fresh ask and link, the old one dead; any no is
 * cleared (Change owner pay and ask again, 7.7). Staff with trip:confirm, on
 * an open trip, for a boat whose owner hasn't said yes. A Requested trip's
 * date is held again to the new deadline.
 */
export const askOwnerAgain: UseCase<{ tripBoatId: string }, { asked: boolean; dueAt: Date | null }> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["confirm"] });
  const { trip, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  assertOpenTrip(trip);
  assertOnTrip(trip, boat);
  const f = (await getOwnerAskFact(ctx.tx, boat.id))!;
  if (f.ownerIsHouse) throw new ConflictError("KOS fleet boats are never asked.");
  if (boat.ownerConfirmedAt) throw new ConflictError("The owner already said yes.");
  const result = await askOwnerNow(ctx, f, { holdDates: trip.stage === "REQUESTED", changed: null });
  const after = await getOwnerAskFact(ctx.tx, boat.id);
  return { asked: result === "ASKED", dueAt: after?.ownerAnswerDueAt ?? null };
};

/**
 * "Text me future requests" on the answer page (9.11): the owner account
 * agrees to texts (sms_consent_at). The link must still be this ask's.
 */
export const agreeToTextsByLink: UseCase<{ token: string }, { changed: boolean }> = async (
  ctx,
  input
) => {
  const { boat } = await lockLinkedBoat(ctx, input.token);
  const changed = await setOwnerSmsConsent(ctx.tx, boat.ownerAccountId, ctx.now);
  if (changed) {
    await logEvent(ctx, {
      ownerAccountId: boat.ownerAccountId,
      type: EVENT_TYPES.CONSENT_CHANGED,
      summary: "Agreed to texts from the answer page",
      contactMethod: "SMS",
      after: { smsConsentAt: ctx.now },
    });
  }
  return { changed };
};

/**
 * The tick, at the owner's deadline (7.8, 10.1 row 12): "No answer from
 * Bayview" on the timeline, once per ask, and the assigned person and the
 * admins alerted with the phone. Nothing is cancelled: the hold stays its 2
 * more hours. Skipped when the ask changed or was answered since the job
 * read it. True when it logged.
 */
export const recordOwnerNoAnswer: UseCase<{ tripBoatId: string; askedAt: Date }, { logged: boolean }> = async (
  ctx,
  input
) => {
  const { trip, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  if (
    closed(trip, boat, ctx.now) ||
    boat.ownerAskedAt?.getTime() !== input.askedAt.getTime() ||
    ownerAnswerState(boat, ctx.now) !== "LATE"
  ) {
    return { logged: false };
  }
  const askKey = input.askedAt.toISOString();
  if (
    await hasTripEventWith(ctx.tx, {
      tripId: trip.id,
      type: EVENT_TYPES.OWNER_NO_ANSWER,
      field: "askKey",
      value: `${boat.id}:${askKey}`,
    })
  ) {
    return { logged: false };
  }
  const f = (await getOwnerAskFact(ctx.tx, boat.id))!;
  const owner = ownerShortName(f.ownerName, f.ownerIsHouse);
  const ref = formatTripRef(f.tripNumber);
  const day = textWhen(f.startsAt, f.endsAt, f.timezone).split(",")[0];
  await logEvent(ctx, {
    tripId: trip.id,
    tripBoatId: boat.id,
    type: EVENT_TYPES.OWNER_NO_ANSWER,
    summary: `No answer from ${owner}`,
    data: { askKey: `${boat.id}:${askKey}`, dueAt: boat.ownerAnswerDueAt?.toISOString() ?? null },
  });
  queueTeamAlert(ctx, {
    kind: "owner_no_answer",
    subject: `${owner} didn't answer · ${ref} · ${day}`,
    heading: `${owner} didn't answer`,
    lines: [
      { label: "Trip", value: ref },
      { label: "Boat", value: f.boatName },
      { label: "When", value: textWhen(f.startsAt, f.endsAt, f.timezone) },
      { label: "Phone", value: f.ownerPhone },
    ],
    note: "The date stays held 2 more hours. Call them and answer for them, ask again, or offer another boat.",
    link: adminTripUrl(trip.id),
    tripId: trip.id,
    dedupeKey: ownerKeys.noAnswer(boat.id, input.askedAt),
  });
  return { logged: true };
};
