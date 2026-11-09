import Link from "next/link";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { myTripHref, tripDay } from "../../trip-presentation";
import { BoatPhoto } from "../BoatPhoto";
import { ProfileCard } from "../ProfileCard";
import { TripStatusBadge } from "./TripStatusBadge";

/** Requests that closed and trips that were cancelled: compact rows in one card, each opening its trip. */
export function ClosedTripsCard({ trips }: { trips: MyTripCard[] }) {
  return (
    <ProfileCard flush>
      <ul>
        {trips.map((trip) => (
          <li key={trip.tripId} className="border-t border-slate-200/80 first:border-t-0">
            <Link
              href={myTripHref(trip.tripId)}
              className="group flex items-center gap-4 px-5 py-3 sm:px-6"
            >
              <BoatPhoto
                src={trip.image}
                alt=""
                sizes="48px"
                className="size-12 shrink-0 rounded-lg"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold text-primary group-hover:underline">
                  {trip.boatName}
                </p>
                <p className="text-[13px] text-slate-500">{tripDay(trip)}</p>
              </div>
              <TripStatusBadge trip={trip} />
            </Link>
          </li>
        ))}
      </ul>
    </ProfileCard>
  );
}
