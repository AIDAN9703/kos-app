import { OPEN_STAGES, OWNER_DECLINE_REASONS } from "@/shared/domain/values";
import {
  answerByWords,
  blocksByDefault,
  DECLINE_REASON_LABELS,
  ownerAnswerState,
} from "./domain/owner-ask";
import type { DeclineChoice, OwnerCharterView } from "./owner-answer.types";
import type { OwnerAskFacts } from "./queries/owner-asks.reads";
import { formatBoatWhen } from "./trip-presentation";
import { formatTripRef } from "@/shared/domain/trip-ref";

const HOUR_MS = 3_600_000;

/** The reason chips, in the order the owner sees them (9.11). */
export const DECLINE_CHOICES: DeclineChoice[] = OWNER_DECLINE_REASONS.map((value) => ({
  value,
  label: DECLINE_REASON_LABELS[value],
  blocksByDefault: blocksByDefault(value),
}));

/**
 * One charter as its owner reads it (OwnerCharterView). Pure but for the
 * names, which the door reads. `seesPay`: the Owner role in the portal only.
 */
export function ownerCharterView(
  f: OwnerAskFacts,
  o: {
    now: Date;
    seesPay: boolean;
    captainName: string | null;
    answeredBy: string | null;
  }
): OwnerCharterView {
  const state = ownerAnswerState(f, o.now);
  const dueAt = f.ownerAnswerDueAt;
  const waiting = state === "WAITING" || state === "LATE";
  return {
    tripBoatId: f.tripBoatId,
    tripRef: formatTripRef(f.tripNumber),
    stage: f.stage,
    boatId: f.boatId,
    boatName: f.boatName,
    boatImage: f.boatImage,
    startsAt: f.startsAt,
    endsAt: f.endsAt,
    timezone: f.timezone,
    localWhen: formatBoatWhen(f.startsAt, f.endsAt, f.timezone, { zone: true }),
    guestCount: f.guestCount,
    occasion: f.occasion?.trim() || null,
    place: f.pickupLocation?.trim() || f.dockInfo?.trim() || null,
    captainFirstName: o.captainName?.trim().split(/\s+/)[0] || null,
    payCents: o.seesPay ? f.ownerPayCents : null,
    answer: {
      state,
      askedAt: f.ownerAskedAt,
      dueAt,
      answerBy: dueAt && waiting ? answerByWords(dueAt, f.timezone) : null,
      dueSoon:
        state === "WAITING" && dueAt !== null && dueAt.getTime() - o.now.getTime() <= HOUR_MS,
      answeredAt: f.ownerConfirmedAt ?? f.ownerDeclinedAt,
      via: f.ownerAnsweredVia,
      answeredBy: o.answeredBy?.trim().split(/\s+/)[0] || null,
      declineReason: (f.ownerDeclineReason as OwnerCharterView["answer"]["declineReason"]) ?? null,
    },
    closed:
      !OPEN_STAGES.includes(f.stage) ||
      f.hiddenUntilPaid ||
      f.removedAt !== null ||
      f.startsAt.getTime() <= o.now.getTime(),
    textsOn: f.ownerSmsConsentAt !== null,
  };
}
