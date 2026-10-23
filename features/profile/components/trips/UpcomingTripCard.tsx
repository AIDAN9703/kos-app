import Image from "next/image";
import Link from "next/link";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { formatCents } from "@/shared/money/cents";
import {
  TRIP_FALLBACK_IMAGE,
  dueDateLabel,
  guestsLabel,
  myTripHref,
  relativeDeparture,
  tripDate,
  tripTimeRange,
} from "../../trip-presentation";
import { ArrowLink } from "../ArrowLink";
import { surfaceInteractive } from "../surface";
import { TripStatusBadge } from "./TripStatusBadge";

/**
 * Reservation-style card for a trip that hasn't happened yet: details on the
 * left, photo on the right (photo on top on phones). One primary action.
 */
export function UpcomingTripCard({ trip }: { trip: MyTripCard }) {
  const countdown = relativeDeparture(trip);
  const time = tripTimeRange(trip);
  const href = myTripHref(trip.tripId);
  const action =
    trip.canPay && trip.stage === "QUOTED"
      ? { label: "Pay to book", href }
      : trip.canPay && trip.balanceCents > 0
        ? { label: "Pay the balance", href }
        : { label: "Trip details", href };

  return (
    <article className={`group overflow-hidden sm:flex sm:flex-row-reverse ${surfaceInteractive}`}>
      <Link
        href={href}
        aria-label={`${trip.boatName} — open trip`}
        className="relative block aspect-[16/10] overflow-hidden sm:aspect-auto sm:w-[38%] sm:shrink-0"
      >
        <Image
          src={trip.image || TRIP_FALLBACK_IMAGE}
          alt={trip.boatName}
          fill
          className="object-cover transition-transform duration-700 group-hover:scale-[1.03]"
          sizes="(max-width: 640px) 100vw, 360px"
        />
      </Link>

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-center gap-2">
          {countdown ? (
            <span className="text-sm font-semibold text-primary">{countdown}</span>
          ) : null}
          <TripStatusBadge trip={trip} />
        </div>

        <h3 className="mt-2 text-xl font-semibold tracking-tight text-primary">
          <Link href={href} className="hover:underline">
            {trip.boatName}
          </Link>
        </h3>

        <div className="mt-3 flex flex-col gap-y-1 text-[15px] text-slate-700 sm:flex-row sm:items-center sm:gap-x-3">
          <span>{tripDate(trip)}</span>
          {time ? (
            <>
              <span aria-hidden className="hidden h-4 w-px bg-gray-300 sm:block" />
              <span>{time}</span>
            </>
          ) : null}
        </div>
        <p className="mt-1 text-[15px] text-slate-500">
          {guestsLabel(trip.guestCount)}
          {trip.boatCount > 1 ? ` · ${trip.boatCount} boats` : ""}
          {trip.pickupLocation ? ` · ${trip.pickupLocation}` : ""}
        </p>

        <div className="mt-auto flex items-center gap-4 pt-5">
          {trip.totalCents > 0 ? (
            <p className="text-sm text-slate-500">
              <span className="font-semibold tabular-nums text-primary">
                {formatCents(trip.totalCents)}
              </span>
              {trip.balanceCents > 0 && trip.paidCents > 0
                ? ` · ${formatCents(trip.balanceCents)} left${trip.dueDate ? `, due ${dueDateLabel(trip.dueDate)}` : ""}`
                : trip.balanceCents === 0
                  ? " · paid"
                  : ""}
            </p>
          ) : null}
          <ArrowLink href={action.href} className="ml-auto">
            {action.label}
          </ArrowLink>
        </div>
      </div>
    </article>
  );
}
