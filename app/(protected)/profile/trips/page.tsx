import type { Metadata } from "next";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { Section } from "@/features/profile/components/Section";
import { EmptyTripsCard } from "@/features/profile/components/trips/EmptyTripsCard";
import { TripTile } from "@/features/profile/components/trips/TripTile";
import { buildOverview, isClosedTrip, splitTrips } from "@/features/profile/trip-presentation";
import { getMyAccount } from "@/features/profile/profile.data";
import { listMyTrips } from "@/features/trips/my-trips.data";
import { plural } from "@/shared/lib/utils/plural";

export const metadata: Metadata = { title: "My trips" };

/** The tiles' grid: one column on a phone, two from 640px, three beside the rail. */
const tiles = "grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3";

/**
 * My trips, where /profile opens: what's ahead (requests, trips ready to
 * book, booked ones), then the trips that happened and the ones cancelled or
 * closed before they did. Every trip is a photo tile (TripTile).
 */
export default async function MyTripsPage() {
  await requireSessionFor("/profile/trips");
  const [trips, account] = await Promise.all([listMyTrips(), getMyAccount()]);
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
        <EmptyTripsCard emailVerified={account?.emailVerified ?? true} />
      ) : (
        <>
          <Section id="upcoming" title="Upcoming">
            {upcoming.length === 0 ? (
              <p className="text-body text-muted-foreground">Nothing booked ahead right now.</p>
            ) : (
              <div className={tiles}>
                {upcoming.map((trip, i) => (
                  <TripTile key={trip.tripId} trip={trip} priority={i < 3} quiet={i !== firstPay} />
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
              <div className={tiles}>
                {happened.map((trip) => (
                  <TripTile key={trip.tripId} trip={trip} past bookAgain />
                ))}
              </div>
            </Section>
          ) : null}

          {closed.length > 0 ? (
            <Section id="closed" title="Cancelled and closed">
              <div className={tiles}>
                {closed.map((trip) => (
                  <TripTile key={trip.tripId} trip={trip} past />
                ))}
              </div>
            </Section>
          ) : null}
        </>
      )}
    </div>
  );
}
