import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/shared/components/ui/button";
import { displayName } from "@/shared/lib/auth/session-user";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { ArrowLink } from "@/features/profile/components/ArrowLink";
import { Monogram } from "@/features/profile/components/Monogram";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { Section } from "@/features/profile/components/Section";
import { LoyaltyCard } from "@/features/profile/components/overview/LoyaltyCard";
import { NextTripCard } from "@/features/profile/components/overview/NextTripCard";
import { ProfileCompletion } from "@/features/profile/components/overview/ProfileCompletion";
import { TodoCard } from "@/features/profile/components/overview/TodoCard";
import { UpcomingTripCard } from "@/features/profile/components/trips/UpcomingTripCard";
import { summarizeLoyalty } from "@/features/profile/loyalty";
import { getMyAccount } from "@/features/profile/profile.data";
import { buildOverview, profileCompletion } from "@/features/profile/trip-presentation";
import { listMyTrips } from "@/features/trips/my-trips.data";

/**
 * The guest's overview: the next trip and what it needs first, then anything
 * else to pay, later trips, and last their points and profile.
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
    <div className="space-y-10">
      <PageHeader
        leading={
          <Monogram
            name={displayName(account.firstName, account.lastName, account.email)}
            src={account.profileImage}
            size={56}
            className="lg:hidden"
          />
        }
        title={`Welcome back${account.firstName ? `, ${account.firstName}` : ""}`}
        action={
          <>
            <Button asChild size="pill" className="hidden h-11 sm:inline-flex">
              <Link href="/#request-to-book">Book a charter</Link>
            </Button>
            <Button asChild variant="soft" size="pill" className="h-11 w-full sm:hidden">
              <Link href="/#request-to-book">Book a charter</Link>
            </Button>
          </>
        }
      />

      {overview.nextTrip ? (
        <Section
          id="next-trip"
          title="Your next trip"
          action={<ArrowLink href="/profile/trips">All trips</ArrowLink>}
        >
          <NextTripCard trip={overview.nextTrip} />
        </Section>
      ) : (
        <ProfileCard title="No upcoming trips">
          <p className="text-[15px] text-slate-600">
            Find a boat for your next day out on the water.
          </p>
          <Button asChild size="pill" className="mt-5">
            <Link href="/boats/search">Explore boats</Link>
          </Button>
        </ProfileCard>
      )}

      <TodoCard trips={overview.attention} />

      {overview.moreUpcoming.length > 0 ? (
        <Section id="later-trips" title="Later trips">
          {overview.moreUpcoming.map((trip) => (
            <UpcomingTripCard key={trip.tripId} trip={trip} />
          ))}
        </Section>
      ) : null}

      <div className={profileIncomplete ? "grid gap-5 md:grid-cols-2 md:items-start" : undefined}>
        <LoyaltyCard loyalty={loyalty} />
        <ProfileCompletion items={completion} />
      </div>
    </div>
  );
}
