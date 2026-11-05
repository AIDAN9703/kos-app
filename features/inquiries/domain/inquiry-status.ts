import { RULES } from "@/shared/domain/policy";
import type { InquiryStatus } from "@/shared/domain/values";
import { StageError } from "@/shared/lib/errors";

/** NEW → REPLIED | CONVERTED | CLOSED; REPLIED → CONVERTED | CLOSED; CLOSED → NEW (reopen). CONVERTED is final. */
const INQUIRY_MOVES: Readonly<Record<InquiryStatus, readonly InquiryStatus[]>> = {
  NEW: ["REPLIED", "CONVERTED", "CLOSED"],
  REPLIED: ["CONVERTED", "CLOSED"],
  CONVERTED: [],
  CLOSED: ["NEW"],
};

const LABELS: Record<InquiryStatus, string> = {
  NEW: "New",
  REPLIED: "Replied",
  CONVERTED: "Converted",
  CLOSED: "Closed",
};

/**
 * A broker's lead that became a trip they can't open (the guest moved to
 * another broker or to KOS first, or the trip was moved since): read only,
 * and its trip isn't named.
 */
export const LEAD_BECAME_TEAMS = "This lead became a trip the KOS team handles now.";

/** Throws StageError (409) when the inquiry can't move from one status to the other. */
export function assertInquiryMove(from: InquiryStatus, to: InquiryStatus): void {
  if (INQUIRY_MOVES[from].includes(to)) return;
  const message =
    from === "CONVERTED"
      ? "This lead became a trip: it can't change."
      : from === "CLOSED"
        ? "This lead is Closed: reopen it first."
        : `A ${LABELS[from]} inquiry can't move to ${LABELS[to]}.`;
  throw new StageError(from, to, message);
}

/** When the reply promised on the site is due (rule 5.3). */
export function replyDueAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + RULES.inquiryReplyHours * 3_600_000);
}
