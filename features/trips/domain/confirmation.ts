import type { StaffAnswerVia } from "@/shared/domain/values";

/** What one boat still needs before the trip is Confirmed (rule 6.3). */
export interface ConfirmationGap {
  tripBoatId: string;
  missing: ("OWNER_OK" | "CAPTAIN")[];
}

/**
 * For each boat still on the trip: the owner's OK and a captain. Dropped
 * boats need neither. Boats with nothing missing are left out.
 */
export function confirmationGaps(
  boats: readonly {
    tripBoatId: string;
    removedAt: Date | null;
    ownerConfirmedAt: Date | null;
    captainUserId: string | null;
  }[]
): ConfirmationGap[] {
  const gaps: ConfirmationGap[] = [];
  for (const b of boats) {
    if (b.removedAt !== null) continue;
    const missing: ConfirmationGap["missing"] = [];
    if (b.ownerConfirmedAt === null) missing.push("OWNER_OK");
    if (b.captainUserId === null) missing.push("CAPTAIN");
    if (missing.length > 0) gaps.push({ tripBoatId: b.tripBoatId, missing });
  }
  return gaps;
}

/** Every boat has its owner's OK and a captain. */
export function readyToConfirm(gaps: readonly ConfirmationGap[]): boolean {
  return gaps.length === 0;
}

/**
 * A trip boat's owner answer wiped: a new time, another boat or a reopened
 * trip needs the owner's yes again (rule 6.4). The ask itself (owner_asked_at,
 * owner_answer_due_at) is wave 4's to reset when it asks again.
 */
export const NO_OWNER_ANSWER = {
  ownerConfirmedAt: null,
  ownerConfirmedByUserId: null,
  ownerConfirmationNote: null,
  ownerDeclinedAt: null,
  ownerDeclineReason: null,
  ownerAnsweredVia: null,
} as const;

/**
 * A yes from the owner (PORTALS 7.6): by link or in the portal, or staff
 * answering for them by phone or text (Answer for the owner, 2.2). How they
 * said it, who recorded it (null for the link), and the note, now optional
 * (0091). A yes clears any no.
 */
export function staffOwnerYes(i: {
  at: Date;
  userId: string | null;
  via: StaffAnswerVia | "LINK" | "PORTAL";
  note: string | null | undefined;
}) {
  return {
    ownerConfirmedAt: i.at,
    ownerConfirmedByUserId: i.userId,
    ownerConfirmationNote: i.note?.trim() || null,
    ownerDeclinedAt: null,
    ownerDeclineReason: null,
    ownerAnsweredVia: i.via,
  };
}
