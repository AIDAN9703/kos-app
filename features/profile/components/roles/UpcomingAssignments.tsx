import { guestsLabel, tripDate, tripTimeRange } from "../../trip-presentation";
import type { CaptainAssignment } from "../../profile.types";
import { BoatPhoto } from "../BoatPhoto";

/**
 * The booked trips a captain or crew member is on, soonest first: the boat,
 * the day and time on its clock, guests and pickup. The captain dashboard's
 * list and the crew page.
 */
export function UpcomingAssignments({ trips }: { trips: CaptainAssignment[] }) {
  if (trips.length === 0) {
    return (
      <p className="text-body text-muted-foreground">
        No upcoming trips. When the team puts you on a charter it shows here with the time and
        pickup.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-border border-y border-border">
      {trips.map((trip) => (
        <li key={trip.id} className="flex items-center gap-4 py-4">
          <BoatPhoto
            src={trip.boatImage}
            alt=""
            sizes="80px"
            className="h-14 w-20 shrink-0 rounded-thumb"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-body font-semibold">{trip.boatName}</p>
            <p className="mt-0.5 text-meta text-muted-foreground">
              {tripDate(trip)}
              {tripTimeRange(trip) ? ` · ${tripTimeRange(trip)}` : ""}
            </p>
            <p className="text-meta text-muted-foreground">
              {guestsLabel(trip.guests)}
              {trip.pickupLocation ? ` · ${trip.pickupLocation}` : ""}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
