import Image from "next/image";
import { guestsLabel, tripDate, tripTimeRange, TRIP_FALLBACK_IMAGE } from "../../trip-presentation";
import type { CaptainAssignment } from "../../profile.types";

/**
 * The booked trips a captain or crew member is on, soonest first: the boat,
 * the day and time on its clock, guests and pickup. The captain dashboard's
 * list and the crew page.
 */
export function UpcomingAssignments({ trips }: { trips: CaptainAssignment[] }) {
  if (trips.length === 0) {
    return (
      <p className="text-[15px] leading-7 text-slate-600">
        No upcoming trips. When the team puts you on a charter it shows here with the time and
        pickup.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-gray-200 border-y border-gray-200">
      {trips.map((trip) => (
        <li key={trip.id} className="flex items-center gap-4 py-4">
          <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-xl bg-muted">
            <Image
              src={trip.boatImage || TRIP_FALLBACK_IMAGE}
              alt=""
              fill
              className="object-cover"
              sizes="80px"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-primary">{trip.boatName}</p>
            <p className="mt-0.5 text-sm text-slate-600">
              {tripDate(trip)}
              {tripTimeRange(trip) ? ` · ${tripTimeRange(trip)}` : ""}
            </p>
            <p className="mt-0.5 text-sm text-slate-500">
              {guestsLabel(trip.guests)}
              {trip.pickupLocation ? ` · ${trip.pickupLocation}` : ""}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
