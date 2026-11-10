import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { myTripHref, tripDay, tripStatus } from "../../trip-presentation";
import { BoatPhoto } from "../BoatPhoto";

/**
 * Trips that have happened, or closed before they did, as a ruled list: the
 * photo, the boat, the day and how it ended. The row opens the trip; with
 * `bookAgain`, a trip that sailed also offers its boat's page to book again.
 */
export function PastTripRows({
  trips,
  bookAgain = false,
}: {
  trips: MyTripCard[];
  bookAgain?: boolean;
}) {
  return (
    <ul className="divide-y divide-border border-y border-border">
      {trips.map((trip) => (
        <li key={trip.tripId} className="relative flex items-center gap-4 py-4">
          <BoatPhoto
            src={trip.image}
            alt=""
            sizes="64px"
            className="size-16 shrink-0 rounded-thumb"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-body font-semibold">
              <Link
                href={myTripHref(trip.tripId)}
                className="after:absolute after:inset-0 hover:underline"
              >
                {trip.boatName}
              </Link>
            </p>
            <p className="text-meta text-muted-foreground">
              {tripDay(trip)} · {tripStatus(trip).label}
            </p>
          </div>
          {bookAgain && trip.boatId ? (
            <Button asChild variant="secondary" size="sm" className="relative">
              <Link href={`/boats/${trip.boatId}`}>Book again</Link>
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
