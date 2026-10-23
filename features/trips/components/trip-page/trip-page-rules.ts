import { OPEN_STAGES } from "@/shared/domain/values";
import type { TripPageVM } from "../../trip-page.types";

/**
 * What the page offers this viewer. The doors check every change again; this
 * only keeps buttons off the page that would be refused. Admins may change
 * any trip; a broker only their own (an unassigned one they claim first).
 */
export function pageRights(trip: TripPageVM) {
  const mine = trip.staff !== null && trip.staff.userId === trip.viewer.userId;
  const canEdit = trip.viewer.canAssign || mine;
  const open = OPEN_STAGES.includes(trip.stage);
  return {
    canEdit,
    open,
    /** Change the trip itself: its boats, times, crew. Only while it's open. */
    editOpen: canEdit && open,
    /** Price it: open trips, and completed ones (changes after the trip, rule 9.6). */
    canPrice: canEdit && (open || trip.stage === "COMPLETED"),
  };
}

/** The trip's boats still on it, in order. */
export function activeBoats(trip: TripPageVM): TripPageVM["boats"] {
  return trip.boats.filter((b) => b.removedAt === null);
}
