import { cleanOfferCode } from "@/features/offers/domain/offer-rules";
import { OPEN_STAGES } from "@/shared/domain/values";
import { mayChangeTrip } from "../../domain/staff-scope";
import type { TripPageVM } from "../../trip-page.types";

/**
 * What the page offers this viewer. The doors check every change again; this
 * only keeps buttons off the page that would be refused. The team
 * (trip:edit) works any trip at any stage. A broker works their own: they
 * write to the guest any time, and change the trip only until it's booked
 * (trip:draft). The owner's answer, the crew, payments and closing a trip
 * are the team's, each behind its own viewer flag.
 */
export function pageRights(trip: TripPageVM) {
  const v = trip.viewer;
  const mine = trip.staff !== null && trip.staff.userId === v.userId;
  const canChange = mayChangeTrip(trip.stage, { canEdit: v.canEdit, mine });
  const open = OPEN_STAGES.includes(trip.stage);
  return {
    /** Send the guest the quote, the pay link or a reply (trip:send). */
    canSend: v.canEdit || mine,
    /** Change the trip: its details, boats, price and notes. */
    canChange,
    open,
    /** Change the trip itself (its boats, times) while it's open. */
    editOpen: canChange && open,
    /** Price it: open trips, and completed ones (changes after the trip, rule 9.6). */
    canPrice: canChange && (open || trip.stage === "COMPLETED"),
  };
}

/** The trip's boats still on it, in order. */
export function activeBoats(trip: TripPageVM): TripPageVM["boats"] {
  return trip.boats.filter((b) => b.removedAt === null);
}

/** What the price editor's code box holds: the trip's own code, none, or another one to check. */
export function codeChange(
  own: string | null,
  typed: string
): { kind: "KEPT" } | { kind: "TAKEN_OFF" } | { kind: "NEW"; code: string } {
  const code = cleanOfferCode(typed);
  if (code === (own ?? "")) return { kind: "KEPT" };
  return code === "" ? { kind: "TAKEN_OFF" } : { kind: "NEW", code };
}
