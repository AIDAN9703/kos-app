import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { cn } from "@/shared/lib/utils/general-utils";
import { myTripHref, tripDay } from "../../trip-presentation";
import { BoatPhoto } from "../BoatPhoto";
import { surfaceInteractive } from "../surface";
import { TripStatusBadge } from "./TripStatusBadge";

/**
 * A trip that's happened, as a photo tile: the whole tile opens the trip, and
 * "Book again" opens the boat's page to book it once more.
 */
export function PastTripTile({ trip }: { trip: MyTripCard }) {
  return (
    <article className={cn(surfaceInteractive, "relative flex h-full flex-col overflow-hidden")}>
      <BoatPhoto
        src={trip.image}
        alt=""
        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 300px"
        className="aspect-[4/3] w-full"
      />
      <div className="flex flex-1 flex-col p-4">
        <h3 className="text-base font-semibold leading-snug text-primary">
          <Link
            href={myTripHref(trip.tripId)}
            className="after:absolute after:inset-0 hover:underline"
          >
            {trip.boatName}
          </Link>
        </h3>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-slate-500">
          {tripDay(trip)}
          <TripStatusBadge trip={trip} />
        </div>
        {trip.boatId ? (
          <Button asChild variant="soft" size="pill" className="relative z-10 mt-4 self-start">
            <Link href={`/boats/${trip.boatId}`}>Book again</Link>
          </Button>
        ) : null}
      </div>
    </article>
  );
}
