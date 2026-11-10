import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { ArrowLink } from "@/features/profile/components/ArrowLink";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { Section } from "@/features/profile/components/Section";
import { LoyaltyCard } from "@/features/profile/components/overview/LoyaltyCard";
import { ProfileCompletion } from "@/features/profile/components/overview/ProfileCompletion";
import { TodoCard } from "@/features/profile/components/overview/TodoCard";
import { UpcomingTripCard } from "@/features/profile/components/trips/UpcomingTripCard";
import { summarizeLoyalty } from "@/features/profile/loyalty";
import { getMyAccount } from "@/features/profile/profile.data";
import { buildOverview, profileCompletion } from "@/features/profile/trip-presentation";
import { listMyTrips } from "@/features/trips/my-trips.data";

/**
 * The guest's overview: the next trip and what it needs first, then anything
 * else to pay, later trips, and last their points and profile. Pay on the
 * next trip is the page's one filled button, so Book a charter is secondary.
 */
export default async function ProfileOverviewPage() {
  await requireSessionFor("/profile");
  const [account, trips] = await Promise.all([getMyAccount(), listMyTrips()]);
  if (!account) redirect("/sign-in");

  const overview = buildOverview(trips);
  const loyalty = summarizeLoyalty(trips);
  const completion = profileCompletion(account);
  const profileIncomplete = completion.some((item) => !item.done);

  return (
    <div className="space-y-12">
      <PageHeader
        title={`Welcome back${account.firstName ? `, ${account.firstName}` : ""}`}
        action={
          <Button asChild variant="secondary" className="max-sm:w-full">
            <Link href="/#request-to-book">Book a charter</Link>
          </Button>
        }
      />

      {overview.nextTrip ? (
        <Section
          id="next-trip"
          title="Your next trip"
          action={<ArrowLink href="/profile/trips">All trips</ArrowLink>}
        >
          <UpcomingTripCard trip={overview.nextTrip} priority />
        </Section>
      ) : (
        <ProfileCard title="No upcoming trips">
          <p className="text-body text-muted-foreground">
            Find a boat for your next day out on the water.
          </p>
          <Button asChild className="mt-6">
            <Link href="/boats/search">Explore boats</Link>
          </Button>
        </ProfileCard>
      )}

      <TodoCard trips={overview.attention} />

      {overview.moreUpcoming.length > 0 ? (
        <Section id="later-trips" title="Later trips">
          <div className="flex flex-col gap-6">
            {overview.moreUpcoming.map((trip) => (
              <UpcomingTripCard key={trip.tripId} trip={trip} quiet />
            ))}
          </div>
        </Section>
      ) : null}

      <div
        className={cn(
          "grid gap-12 border-t border-border pt-10",
          profileIncomplete && "md:grid-cols-2"
        )}
      >
        <LoyaltyCard loyalty={loyalty} />
        <ProfileCompletion items={completion} />
      </div>
    </div>
  );
}
