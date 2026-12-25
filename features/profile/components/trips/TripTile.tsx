import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { formatCents } from "@/shared/money/cents";
import {
  dueDateLabel,
  guestsLabel,
  myTripHref,
  payHref,
  relativeDeparture,
  tripDay,
  tripStatus,
  tripWhen,
} from "../../trip-presentation";
import { BoatPhoto } from "../BoatPhoto";
import { TripStatusBadge } from "./TripStatusBadge";

/**
 * A trip as a tile, like a boat in the search: the boat's photo, and under
 * it, with no box around them, its status, the boat, when, and what's owed.
 * The whole tile opens the trip. A trip the guest can pay for carries its Pay
 * button; a past one that sailed can offer its boat again.
 */
export function TripTile({
  trip,
  past = false,
  priority = false,
  quiet = false,
  bookAgain = false,
}: {
  trip: MyTripCard;
  /** Happened, or closed before it did: the day and how it ended, nothing to pay. */
  past?: boolean;
  /** One of the first photos on the page: it loads first. */
  priority?: boolean;
  /** Pay as a secondary button: another tile on the page holds the filled one. */
  quiet?: boolean;
  /** A past trip that sailed: offer its boat's page. */
  bookAgain?: boolean;
}) {
  const href = myTripHref(trip.tripId);
  const countdown = past ? null : relativeDeparture(trip);
  const money = past ? null : tileMoney(trip);
  const pay = !past && trip.canPay ? trip.payNow : null;
  const facts = [
    guestsLabel(trip.guestCount),
    trip.boatCount > 1 ? `${trip.boatCount} boats` : null,
  ].filter(Boolean);

  return (
    <article className="group relative flex flex-col">
      <BoatPhoto
        src={trip.image}
        alt=""
        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 300px"
        priority={priority}
        className="aspect-[4/3] w-full rounded-card transition-opacity duration-150 group-hover:opacity-90"
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {past ? (
          <p className="text-meta text-muted-foreground">{tripStatus(trip).label}</p>
        ) : (
          <>
            <TripStatusBadge trip={trip} />
            {countdown ? <p className="text-meta text-muted-foreground">{countdown}</p> : null}
          </>
        )}
      </div>
      <h3 className="mt-1.5 text-body font-semibold">
        {/* The link covers the tile; the buttons below sit above it. */}
        <Link href={href} className="after:absolute after:inset-0 group-hover:underline">
          {trip.boatName}
        </Link>
      </h3>
      <p className="text-meta text-muted-foreground">{past ? tripDay(trip) : tripWhen(trip)}</p>
      {past || facts.length === 0 ? null : (
        <p className="text-meta text-muted-foreground">{facts.join(", ")}</p>
      )}

      {money ? (
        <p className="mt-2 text-meta text-muted-foreground">
          <span className="font-semibold text-foreground tabular-nums">{money.main}</span>
          {money.sub ? `. ${money.sub}` : null}
        </p>
      ) : null}

      {pay ? (
        <Button
          asChild
          size="sm"
          variant={quiet ? "secondary" : "default"}
          className="relative mt-3 self-start"
        >
          <Link href={payHref(trip.tripId)}>Pay {formatCents(pay.amountCents)}</Link>
        </Button>
      ) : null}
      {bookAgain && trip.boatId ? (
        <Button asChild size="sm" variant="secondary" className="relative mt-3 self-start">
          <Link href={`/boats/${trip.boatId}`}>Book again</Link>
        </Button>
      ) : null}
    </article>
  );
}

/**
 * What's owed, under the tile: the balance and when it's due (in grey,
 * overdue or not: the status tag is the one place overdue shows in red),
 * else the total (paid in full, or a quote's). Null before there's a price.
 */
function tileMoney(trip: MyTripCard): { main: string; sub: string | null } | null {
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
  const main = `Balance ${formatCents(trip.balanceCents)}`;
  if (trip.clearing) return { main, sub: "Bank payment clearing" };
  const due = trip.dueDate ? dueDateLabel(trip.dueDate) : null;
  return {
    main,
    sub: due ? `${trip.overdue ? "Was due" : "Due"} ${due}` : "Due before your trip",
  };
}
