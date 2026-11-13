import Link from "next/link";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { tripPoints } from "../../loyalty";
import { myTripHref, tripDay } from "../../trip-presentation";
import { BoatPhoto } from "../BoatPhoto";

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * The trips behind the points, newest first: a completed charter's points
 * are earned; a booked one's are on the way until it sails. Each row opens
 * its trip.
 */
export function TripPointsList({ trips }: { trips: MyTripCard[] }) {
  return (
    <ul className="divide-y divide-border border-y border-border">
      {trips.map((trip) => {
        const earned = trip.stage === "COMPLETED";
        return (
          <li key={trip.tripId} className="relative flex items-center gap-4 py-4">
            <BoatPhoto
              src={trip.image}
              alt=""
              sizes="56px"
              className="size-14 shrink-0 rounded-thumb"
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
              <p className="text-meta text-muted-foreground">{tripDay(trip)}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-body font-semibold tabular-nums">+{fmt(tripPoints(trip))}</p>
              <p className="text-meta text-muted-foreground">{earned ? "Earned" : "On the way"}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
