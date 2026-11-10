import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { TripStatusBadge } from "@/features/profile/components/trips/TripStatusBadge";
import { guestsLabel } from "@/features/profile/trip-presentation";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { formatBoatWhen } from "@/features/trips/trip-presentation";

/**
 * The trip page's header: the boat's photo, clean, then the boat with the
 * trip's one status tag, when it is, and the countdown with the guests.
 */
export function TripHero({
  trip,
  countdown,
  className,
}: {
  trip: MyTripVM;
  countdown: string | null;
  /** Layout only. */
  className?: string;
}) {
  const first = trip.boats[0] ?? null;
  const title =
    trip.boats.length > 1 ? `${trip.boatName} + ${trip.boats.length - 1} more` : trip.boatName;
  const guests = trip.boats.reduce((sum, b) => sum + b.guestCount, 0);
  const when = first
    ? formatBoatWhen(first.startsAt, first.endsAt, trip.timezone, { tight: true })
    : null;
  const meta = [countdown, first ? guestsLabel(guests) : null].filter(Boolean).join(" · ");

  return (
    <header className={className}>
      <BoatPhoto
        src={trip.image}
        alt={trip.boatName}
        sizes="(max-width: 1120px) 100vw, 1040px"
        priority
        className="aspect-[16/9] w-full rounded-card sm:aspect-[21/9]"
      />
      <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-display font-semibold">{title}</h1>
        <TripStatusBadge trip={trip} />
      </div>
      {when ? <p className="mt-1 text-body text-muted-foreground">{when}</p> : null}
      {meta ? <p className="text-meta text-muted-foreground">{meta}</p> : null}
    </header>
  );
}
