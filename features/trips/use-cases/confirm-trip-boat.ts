import type { StaffAnswerVia } from "@/shared/domain/values";
import type { UseCase } from "@/shared/lib/use-case";
import { answerForOwner } from "./answer-owner";

/**
 * Answer for the owner, yes (rule 6.3, PORTALS 2.2): the owner said yes by
 * phone or text. The same code as every other answer (answerForOwner): the
 * note is optional, owner_answered_via says how, the owner is told what was
 * recorded, an asked Requested trip sends its quote, and when every boat is
 * ready the trip is CONFIRMED. Needs trip:confirm.
 */
export const confirmTripBoat: UseCase<
  { tripBoatId: string; via?: StaffAnswerVia; note?: string | null },
  { tripConfirmed: boolean }
> = async (ctx, input) => {
  const result = await answerForOwner(ctx, {
    tripBoatId: input.tripBoatId,
    via: input.via ?? "PHONE",
    note: input.note,
    answer: "YES",
  });
  return { tripConfirmed: result.outcome === "YES" && result.tripConfirmed };
};
