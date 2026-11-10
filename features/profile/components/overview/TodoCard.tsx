import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { formatCents } from "@/shared/money/cents";
import { moneyWords, myTripHref, payHref, tripDay } from "../../trip-presentation";
import { Section } from "../Section";
import { TripStatusBadge } from "../trips/TripStatusBadge";

/**
 * Other trips waiting on the guest to pay, one ruled row each: a trip ready
 * to book or a balance due. The tag says when it's overdue; the money line
 * stays grey. Hidden when there's nothing to do.
 */
export function TodoCard({ trips }: { trips: MyTripCard[] }) {
  if (trips.length === 0) return null;
  return (
    <Section id="to-do" title="To do">
      <ul className="divide-y divide-border border-y border-border">
        {trips.map((trip) => {
          const money = moneyWords(trip);
          return (
            <li
              key={trip.tripId}
              className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body">
                  <Link href={myTripHref(trip.tripId)} className="font-semibold hover:underline">
                    {trip.boatName}
                  </Link>
                  <TripStatusBadge trip={trip} />
                </p>
                <p className="mt-1 text-meta text-muted-foreground">
                  {money ? `${tripDay(trip)} · ${money}` : tripDay(trip)}
                </p>
              </div>
              {trip.payNow ? (
                <Button asChild variant="secondary" size="sm" className="self-start sm:self-auto">
                  <Link href={payHref(trip.tripId)}>
                    Pay {formatCents(trip.payNow.amountCents)}
                  </Link>
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
