import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { TripStatusBadge } from "@/features/profile/components/trips/TripStatusBadge";
import { guestsLabel } from "@/features/profile/trip-presentation";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { formatBoatWhen } from "@/features/trips/trip-presentation";

/**
 * The trip page's photo header: the trip number, the boat and when, over the
 * boat's photo (the navy crest without one). A trip still ahead leads with
 * its countdown; a past or closed one with its status.
 */
export function TripHero({ trip, countdown }: { trip: MyTripVM; countdown: string | null }) {
  const first = trip.boats[0] ?? null;
  const title =
    trip.boats.length > 1 ? `${trip.boatName} + ${trip.boats.length - 1} more` : trip.boatName;
  const guests = trip.boats.reduce((sum, b) => sum + b.guestCount, 0);
  const when = first
    ? `${formatBoatWhen(first.startsAt, first.endsAt, trip.timezone, { tight: true })} · ${guestsLabel(guests)}`
    : null;

  return (
    <header className="relative overflow-hidden rounded-2xl">
      <BoatPhoto
        src={trip.image}
        alt={trip.boatName}
        sizes="(max-width: 1280px) 100vw, 1200px"
        priority
        className="h-56 sm:h-72 lg:h-[340px]"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-linear-to-t from-black/70 via-black/20 to-transparent"
      />
      <div className="absolute inset-x-0 bottom-0 p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          {countdown ? (
            <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-semibold text-primary">
              {countdown}
            </span>
          ) : (
            <TripStatusBadge trip={trip} />
          )}
          <p className="text-[13px] font-medium text-white/80">Trip {trip.tripRef}</p>
        </div>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white drop-shadow-md sm:text-4xl">
          {title}
        </h1>
        {when ? <p className="mt-1.5 text-[15px] text-white/90">{when}</p> : null}
      </div>
    </header>
  );
}
