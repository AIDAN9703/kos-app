import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import {
  guestsLabel,
  moneyWords,
  myTripHref,
  payHref,
  relativeDeparture,
  totalWords,
  tripWhen,
} from "../../trip-presentation";
import { ArrowLink } from "../ArrowLink";
import { BoatPhoto } from "../BoatPhoto";
import { surface } from "../surface";
import { TripStatusBadge } from "./TripStatusBadge";

/**
 * Reservation-style card for a trip that hasn't happened yet: details on the
 * left, photo on the right (photo on top on phones), what's owed under a
 * hairline, and Pay when the guest can pay now.
 */
export function UpcomingTripCard({ trip }: { trip: MyTripCard }) {
  const href = myTripHref(trip.tripId);
  const countdown = relativeDeparture(trip);
  const money = moneyWords(trip);
  const total = totalWords(trip);
  const facts = [
    guestsLabel(trip.guestCount),
    trip.boatCount > 1 ? `${trip.boatCount} boats` : null,
    trip.pickupLocation,
  ].filter(Boolean);

  return (
    <article className={cn(surface, "overflow-hidden sm:flex sm:flex-row-reverse")}>
      <Link href={href} tabIndex={-1} aria-hidden className="block sm:w-[38%] sm:shrink-0">
        <BoatPhoto
          src={trip.image}
          alt={trip.boatName}
          sizes="(max-width: 640px) 100vw, 360px"
          className="aspect-[16/10] h-full w-full sm:aspect-auto sm:min-h-[220px]"
        />
      </Link>

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          {countdown ? (
            <span className="text-[13px] font-semibold text-primary">{countdown}</span>
          ) : null}
          <TripStatusBadge trip={trip} />
        </div>
        <h3 className="mt-2 text-xl font-semibold tracking-tight text-primary">
          <Link href={href} className="hover:underline">
            {trip.boatName}
          </Link>
        </h3>
        <p className="mt-2 text-[15px] text-slate-800">{tripWhen(trip)}</p>
        <p className="mt-0.5 text-[13px] text-slate-500">{facts.join(" · ")}</p>

        <div className="mt-auto pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-4">
            <div className="min-w-0">
              {money ? (
                <p
                  className={cn(
                    "text-[15px]",
                    money.overdue ? "font-semibold text-destructive" : "text-slate-800"
                  )}
                >
                  {money.text}
                </p>
              ) : null}
              {total ? <p className="text-[13px] text-slate-500">{total}</p> : null}
            </div>
            {trip.canPay && trip.payNow ? (
              <Button asChild size="pill">
                <Link href={payHref(trip.tripId)}>Pay {formatCents(trip.payNow.amountCents)}</Link>
              </Button>
            ) : (
              <ArrowLink href={href}>View trip</ArrowLink>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
