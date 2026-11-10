import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import { Card } from "@/shared/components/ui/card";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { formatCents } from "@/shared/money/cents";
import {
  dueDateLabel,
  guestsLabel,
  myTripHref,
  payHref,
  relativeDeparture,
  tripWhen,
} from "../../trip-presentation";
import { BoatPhoto } from "../BoatPhoto";
import { TripStatusBadge } from "./TripStatusBadge";

/**
 * A trip that hasn't happened yet, as a reservation: the countdown and its
 * status, the boat, when and who; under a hairline, what's owed on the left
 * and the one thing to do on the right (Pay when the guest can pay, else
 * View trip). The photo sits on top on phones and on the right from md. The
 * status tag is the only place an overdue balance shows in red.
 */
export function UpcomingTripCard({
  trip,
  priority = false,
  quiet = false,
}: {
  trip: MyTripCard;
  /** The first card on the page: its photo loads first. */
  priority?: boolean;
  /** Pay as a secondary button: another card on the page holds the filled one. */
  quiet?: boolean;
}) {
  const href = myTripHref(trip.tripId);
  const countdown = relativeDeparture(trip);
  const money = cardMoney(trip);
  const facts = [
    guestsLabel(trip.guestCount),
    trip.boatCount > 1 ? `${trip.boatCount} boats` : null,
  ].filter(Boolean);
  const pay = trip.canPay ? trip.payNow : null;

  return (
    <Card className="overflow-hidden md:grid md:grid-cols-[minmax(0,1fr)_300px]">
      <Link href={href} tabIndex={-1} aria-hidden className="block md:order-last">
        <BoatPhoto
          src={trip.image}
          alt={trip.boatName}
          sizes="(max-width: 768px) 100vw, 300px"
          priority={priority}
          className="aspect-[3/2] w-full md:aspect-auto md:h-full md:min-h-60"
        />
      </Link>

      <div className="flex flex-col p-5 md:p-6">
        <div className="flex flex-wrap items-center gap-2">
          {countdown ? <p className="text-meta text-muted-foreground">{countdown}</p> : null}
          <TripStatusBadge trip={trip} />
        </div>
        <h3 className="mt-2 text-lead font-semibold">
          <Link href={href} className="hover:underline">
            {trip.boatName}
          </Link>
        </h3>
        <p className="mt-1 text-body">{tripWhen(trip)}</p>
        <p className="text-meta text-muted-foreground">{facts.join(" · ")}</p>

        <div className="mt-auto pt-5">
          <div className="flex items-center justify-between gap-3 border-t border-border pt-5">
            <div className="min-w-0">
              {money ? (
                <>
                  <p className="text-body font-semibold tabular-nums">{money.main}</p>
                  {money.sub ? (
                    <p className="text-meta text-muted-foreground">{money.sub}</p>
                  ) : null}
                </>
              ) : null}
            </div>
            {pay ? (
              <Button asChild variant={quiet ? "secondary" : "default"}>
                <Link href={payHref(trip.tripId)}>Pay {formatCents(pay.amountCents)}</Link>
              </Button>
            ) : (
              <Button asChild variant="secondary">
                <Link href={href}>View trip</Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

/**
 * The card's money, left of its button: the balance and when it's due (in
 * grey, overdue or not), else the total (paid in full, or a quote's). Null
 * before there's a price.
 */
function cardMoney(trip: MyTripCard): { main: string; sub: string | null } | null {
  if (trip.stage === "QUOTED") {
    if (trip.totalCents <= 0) return null;
    return {
      main: `Total ${formatCents(trip.totalCents)}`,
      sub: trip.canPay && trip.payNow ? "Pay to reserve your date" : null,
    };
  }
  if ((trip.stage !== "RESERVED" && trip.stage !== "CONFIRMED") || trip.totalCents <= 0) {
    return null;
  }
  if (trip.balanceCents <= 0) {
    // A reserved trip's tag already says "Paid in full"; a confirmed one's says "Confirmed".
    return {
      main: `Total ${formatCents(trip.totalCents)}`,
      sub: trip.stage === "CONFIRMED" ? "Paid in full" : null,
    };
  }
  const due = trip.dueDate ? dueDateLabel(trip.dueDate) : null;
  return {
    main: `Balance ${formatCents(trip.balanceCents)}`,
    sub: due ? `${trip.overdue ? "Was due" : "Due"} ${due}` : "Due before your trip",
  };
}
