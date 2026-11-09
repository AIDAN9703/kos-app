import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { Section } from "@/features/profile/components/Section";
import { ClosedTripsCard } from "@/features/profile/components/trips/ClosedTripsCard";
import { EmptyTripsCard } from "@/features/profile/components/trips/EmptyTripsCard";
import { PastTripTile } from "@/features/profile/components/trips/PastTripTile";
import { UpcomingTripCard } from "@/features/profile/components/trips/UpcomingTripCard";
import { buildOverview, isClosedTrip, splitTrips } from "@/features/profile/trip-presentation";
import { listMyTrips } from "@/features/trips/my-trips.data";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * My trips: what's ahead (requests, trips ready to book, booked ones), the
 * trips that happened, then the ones cancelled or closed before they did.
 */
export default async function MyTripsPage() {
  await requireSessionFor("/profile/trips");
  const trips = await listMyTrips();
  const { upcoming, past } = splitTrips(trips);
  const happened = past.filter((trip) => !isClosedTrip(trip));
  const closed = past.filter(isClosedTrip);
  const { stats } = buildOverview(trips);
  const history = [
    stats.tripsCompleted > 0 ? plural(stats.tripsCompleted, "trip") : null,
    stats.hoursOnWater > 0 ? `${plural(stats.hoursOnWater, "hour")} on the water` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-10">
      <PageHeader title="My trips" />

      {trips.length === 0 ? (
        <EmptyTripsCard />
      ) : (
        <>
          <Section id="upcoming" title="Upcoming">
            {upcoming.length === 0 ? (
              <p className="text-[15px] leading-7 text-slate-500">
                Nothing booked ahead right now.
              </p>
            ) : (
              upcoming.map((trip) => <UpcomingTripCard key={trip.tripId} trip={trip} />)
            )}
          </Section>

          {happened.length > 0 ? (
            <Section
              id="past"
              title="Past"
              action={history ? <p className="text-[13px] text-slate-500">{history}</p> : null}
            >
              <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {happened.map((trip) => (
                  <li key={trip.tripId}>
                    <PastTripTile trip={trip} />
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {closed.length > 0 ? (
            <Section id="closed" title="Cancelled and closed">
              <ClosedTripsCard trips={closed} />
            </Section>
          ) : null}
        </>
      )}
    </div>
  );
}
