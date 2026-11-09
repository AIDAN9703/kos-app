import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import { moneyWords, myTripHref, payHref, tripDay } from "../../trip-presentation";
import { ProfileCard } from "../ProfileCard";
import { TripStatusBadge } from "../trips/TripStatusBadge";

/**
 * Trips waiting on the guest to pay, one row each: a trip ready to book or a
 * balance due. Hidden when there's nothing to do.
 */
export function TodoCard({ trips }: { trips: MyTripCard[] }) {
  if (trips.length === 0) return null;
  return (
    <ProfileCard id="to-do" title="To do">
      <ul>
        {trips.map((trip) => {
          const money = moneyWords(trip);
          return (
            <li
              key={trip.tripId}
              className="flex flex-col gap-3 border-t border-slate-200/80 py-4 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1.5">
                <TripStatusBadge trip={trip} />
                <p className="text-[15px] text-slate-800">
                  <Link
                    href={myTripHref(trip.tripId)}
                    className="font-semibold text-primary hover:underline"
                  >
                    {trip.boatName}
                  </Link>{" "}
                  · {tripDay(trip)}
                </p>
                {money ? (
                  <p
                    className={cn(
                      "text-[13px]",
                      money.overdue ? "font-semibold text-destructive" : "text-slate-500"
                    )}
                  >
                    {money.text}
                  </p>
                ) : null}
              </div>
              {trip.payNow ? (
                <Button asChild variant="soft" size="pill" className="self-start sm:self-auto">
                  <Link href={payHref(trip.tripId)}>
                    Pay {formatCents(trip.payNow.amountCents)}
                  </Link>
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </ProfileCard>
  );
}
