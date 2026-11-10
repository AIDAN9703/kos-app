import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { Section } from "@/features/profile/components/Section";
import { EmptyTripsCard } from "@/features/profile/components/trips/EmptyTripsCard";
import { PastTripRows } from "@/features/profile/components/trips/PastTripRows";
import { UpcomingTripCard } from "@/features/profile/components/trips/UpcomingTripCard";
import { buildOverview, isClosedTrip, splitTrips } from "@/features/profile/trip-presentation";
import { listMyTrips } from "@/features/trips/my-trips.data";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * My trips: what's ahead (requests, trips ready to book, booked ones) as
 * cards, then the trips that happened and the ones cancelled or closed
 * before they did, as ruled rows.
 */
export default async function MyTripsPage() {
  await requireSessionFor("/profile/trips");
  const trips = await listMyTrips();
  const { upcoming, past } = splitTrips(trips);
  const happened = past.filter((trip) => !isClosedTrip(trip));
  const closed = past.filter(isClosedTrip);
  // One filled Pay per page: the first trip that can be paid; the rest are quiet.
  const firstPay = upcoming.findIndex((trip) => trip.canPay && trip.payNow);
  const { stats } = buildOverview(trips);
  const history = [
    stats.tripsCompleted > 0 ? plural(stats.tripsCompleted, "trip") : null,
    stats.hoursOnWater > 0 ? `${plural(stats.hoursOnWater, "hour")} on the water` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-12">
      <PageHeader title="My trips" />

      {trips.length === 0 ? (
        <EmptyTripsCard />
      ) : (
        <>
          <Section id="upcoming" title="Upcoming">
            {upcoming.length === 0 ? (
              <p className="text-body text-muted-foreground">Nothing booked ahead right now.</p>
            ) : (
              <div className="flex flex-col gap-6">
                {upcoming.map((trip, i) => (
                  <UpcomingTripCard
                    key={trip.tripId}
                    trip={trip}
                    priority={i === 0}
                    quiet={i !== firstPay}
                  />
                ))}
              </div>
            )}
          </Section>

          {happened.length > 0 ? (
            <Section
              id="past"
              title="Past"
              action={history ? <p className="text-meta text-muted-foreground">{history}</p> : null}
            >
              <PastTripRows trips={happened} bookAgain />
            </Section>
          ) : null}

          {closed.length > 0 ? (
            <Section id="closed" title="Cancelled and closed">
              <PastTripRows trips={closed} />
            </Section>
          ) : null}
        </>
      )}
    </div>
  );
}
