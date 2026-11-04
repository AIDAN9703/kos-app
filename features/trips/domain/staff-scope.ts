import type { TripStage } from "@/shared/domain/values";
import { isDraftStage } from "./stages";

/**
 * Which trips a staff member may open (PORTALS 5.1): an admin every one; a
 * broker only their own (Assigned to them). The same rule as the doors'
 * assertTripAccess and the list's scope, for screens that show other trips
 * without opening them (the Calendar, Earnings). And which they may change
 * (mayChangeTrip), for the trip page and the Trips list's Next.
 */

export interface StaffViewer {
  userId: string;
  /** trip:view-all (admins). */
  viewAll: boolean;
}

/** `staffUserId`: who the trip is assigned to, null when no one is. */
export function staffMayOpen(staffUserId: string | null, viewer: StaffViewer): boolean {
  return viewer.viewAll || staffUserId === viewer.userId;
}

/**
 * The trips of `tripIds` the viewer may open, from who each is assigned to.
 * A trip missing from `staffOf` (gone, or hidden until paid) isn't one.
 */
export function openableTrips(
  tripIds: readonly string[],
  staffOf: ReadonlyMap<string, string | null>,
  viewer: StaffViewer
): Set<string> {
  return new Set(tripIds.filter((id) => staffOf.has(id) && staffMayOpen(staffOf.get(id) ?? null, viewer)));
}

/**
 * The viewer may change the trip (its details, boats, price and notes): the
 * team (trip:edit) at any stage, the broker it's assigned to (`mine`) only
 * until it's booked (trip:draft). The doors say the same (assertMayChangeTrip).
 */
export function mayChangeTrip(stage: TripStage, viewer: { canEdit: boolean; mine: boolean }): boolean {
  return viewer.canEdit || (viewer.mine && isDraftStage(stage));
}
