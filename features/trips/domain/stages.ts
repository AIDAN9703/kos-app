import { StageError } from "@/shared/lib/errors";
import {
  BOOKED_STAGES,
  DATE_HOLDING_STAGES,
  type BookedVia,
  type TripStage,
} from "@/shared/domain/values";
import type { Cents } from "@/shared/money/types";

/**
 * Where each stage can go. Closing a trip goes to LOST when nothing was
 * received and to CANCELLED when money was (assertMove checks which).
 * QUOTED → QUOTED is re-sending the quote; CONFIRMED → RESERVED is a boat or
 * time change (rule 6.4); LOST → REQUESTED reopens. COMPLETED and CANCELLED
 * are final.
 */
export const STAGE_MOVES: Readonly<Record<TripStage, readonly TripStage[]>> = Object.freeze({
  REQUESTED: ["QUOTED", "RESERVED", "LOST", "CANCELLED"],
  QUOTED: ["QUOTED", "RESERVED", "LOST", "CANCELLED"],
  RESERVED: ["CONFIRMED", "COMPLETED", "CANCELLED", "LOST"],
  CONFIRMED: ["RESERVED", "COMPLETED", "CANCELLED", "LOST"],
  COMPLETED: [],
  LOST: ["REQUESTED"],
  CANCELLED: [],
});

const LABELS: Record<TripStage, string> = {
  REQUESTED: "Requested",
  QUOTED: "Quoted",
  RESERVED: "Reserved",
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  LOST: "Lost",
  CANCELLED: "Cancelled",
};

/** Why the move is refused, or null when it's allowed. */
function refusal(from: TripStage, to: TripStage, ctx: { receivedCents: Cents }): string | null {
  const received = ctx.receivedCents > 0;
  if (STAGE_MOVES[from].length === 0) {
    return `This trip is ${LABELS[from]}: its stage can't change.`;
  }
  if (from === "LOST" && to !== "REQUESTED") return "This trip is Lost: reopen it first.";
  if (!STAGE_MOVES[from].includes(to)) {
    return `A ${LABELS[from]} trip can't move to ${LABELS[to]}.`;
  }
  if (to === "LOST" && received) return "Money was received on this trip: cancel it instead.";
  if (to === "CANCELLED" && !received) {
    return "Nothing was received on this trip: mark it lost instead.";
  }
  return null;
}

/** Throws StageError (409) with a plain reason when the move isn't allowed. */
export function assertMove(from: TripStage, to: TripStage, ctx: { receivedCents: Cents }): void {
  const reason = refusal(from, to, ctx);
  if (reason !== null) throw new StageError(from, to, reason);
}

/** Reserved, Confirmed or Completed: "Booked" in reports (rule 6.8). */
export function isBooked(stage: TripStage): boolean {
  return BOOKED_STAGES.includes(stage);
}

/** Quoted, Reserved or Confirmed hold the boat's dates. */
export function holdsDates(stage: TripStage): boolean {
  return DATE_HOLDING_STAGES.includes(stage);
}

/** Requested or Quoted: open, not booked yet. A broker may still change their own (trip:draft). */
export function isDraftStage(stage: TripStage): boolean {
  return stage === "REQUESTED" || stage === "QUOTED";
}

/**
 * A trip staff saved and haven't sent yet. It's the team's working copy: its
 * guest sees nothing of it (their trips, its page, its messages) until the
 * quote goes. A guest's own request is Requested too, and theirs to see.
 * staffDraftSql (queries/trip-sql.ts) is the same rule in SQL.
 */
export function isStaffDraft(trip: { stage: TripStage; bookedVia: BookedVia }): boolean {
  return trip.stage === "REQUESTED" && trip.bookedVia === "STAFF";
}
