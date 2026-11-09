import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { PROFILE_MESSAGES_HREF } from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import {
  guestsLabel,
  moneyWords,
  myTripHref,
  payHref,
  relativeDeparture,
  tripWhen,
} from "../../trip-presentation";
import { ArrowLink } from "../ArrowLink";
import { BoatPhoto } from "../BoatPhoto";
import { surface } from "../surface";
import { TripStatusBadge } from "../trips/TripStatusBadge";

/**
 * The trip the overview leads with: the photo with its countdown, when and
 * who, what's owed, and the one thing to do next (pay, when the guest can).
 */
export function NextTripCard({ trip }: { trip: MyTripCard }) {
  const href = myTripHref(trip.tripId);
  const countdown = relativeDeparture(trip);
  const money = moneyWords(trip);
  const facts = [
    guestsLabel(trip.guestCount),
    trip.boatCount > 1 ? `${trip.boatCount} boats` : null,
    trip.pickupLocation,
  ].filter(Boolean);

  return (
    <article
      aria-label={`Your next trip: ${trip.boatName}`}
      className={cn(surface, "overflow-hidden lg:grid lg:grid-cols-[44%_1fr]")}
    >
      <Link href={href} tabIndex={-1} aria-hidden className="relative block">
        <BoatPhoto
          src={trip.image}
          alt={trip.boatName}
          sizes="(max-width: 1024px) 100vw, 420px"
          priority
          className="aspect-[16/10] h-full w-full lg:aspect-auto lg:min-h-[280px]"
        />
        {countdown ? (
          <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-primary shadow-sm">
            {countdown}
          </span>
        ) : null}
      </Link>

      <div className="flex flex-col p-5 sm:p-6">
        <TripStatusBadge trip={trip} className="self-start" />
        <h3 className="mt-3 text-xl font-semibold tracking-tight text-primary">
          <Link href={href} className="hover:underline">
            {trip.boatName}
          </Link>
        </h3>
        <p className="mt-2 text-[15px] text-slate-800">{tripWhen(trip)}</p>
        <p className="mt-0.5 text-[13px] text-slate-500">{facts.join(" · ")}</p>

        {money ? (
          <p
            className={cn(
              "mt-5 border-t border-slate-200/80 pt-4 text-[15px]",
              money.overdue ? "font-semibold text-destructive" : "text-slate-800"
            )}
          >
            {money.text}
          </p>
        ) : null}

        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-3 pt-5">
          {trip.canPay && trip.payNow ? (
            <Button asChild size="pill">
              <Link href={payHref(trip.tripId)}>Pay {formatCents(trip.payNow.amountCents)}</Link>
            </Button>
          ) : null}
          <Button asChild variant="soft" size="pill">
            <Link href={`${PROFILE_MESSAGES_HREF}/${trip.tripId}`}>Messages</Link>
          </Button>
          <ArrowLink href={href}>View trip</ArrowLink>
        </div>
      </div>
    </article>
  );
}
