import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { Section } from "@/features/profile/components/Section";
import { EmptyTripsCard } from "@/features/profile/components/trips/EmptyTripsCard";
import { PastTripTile } from "@/features/profile/components/trips/PastTripTile";
import { UpcomingTripCard } from "@/features/profile/components/trips/UpcomingTripCard";
import { splitTrips } from "@/features/profile/trip-presentation";
import { listMyTrips } from "@/features/trips/my-trips.data";

/** My trips: what's ahead (requests, trips ready to book, booked ones), then the past. */
export default async function MyTripsPage() {
  await requireSessionFor("/profile/trips");
  const trips = await listMyTrips();
  const { upcoming, past } = splitTrips(trips);

  return (
    <div className="space-y-12">
      <PageHeader
        title="My trips"
        description={
          trips.length === 0
            ? "Every charter you book with KOS Yachts lives here."
            : `${trips.length} ${trips.length === 1 ? "trip" : "trips"} with KOS Yachts so far.`
        }
      />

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

          {past.length > 0 ? (
            <Section id="past" title="Past">
              <ul className="grid gap-5 sm:grid-cols-2">
                {past.map((trip) => (
                  <li key={trip.tripId}>
                    <PastTripTile trip={trip} />
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </>
      )}
    </div>
  );
}
