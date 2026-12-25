import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { Section } from "@/features/profile/components/Section";
import { PointsPanel } from "@/features/profile/components/club/PointsPanel";
import { TripPointsList } from "@/features/profile/components/club/TripPointsList";
import {
  POINTS_PER_DOLLAR,
  REDEMPTION,
  SHOW_CREDIT,
  summarizeLoyalty,
} from "@/features/profile/loyalty";
import { getMyAccount } from "@/features/profile/profile.data";
import { listMyTrips } from "@/features/trips/my-trips.data";
import { Button } from "@/shared/components/ui/button";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { BOOKED_STAGES } from "@/shared/domain/values";

export const metadata: Metadata = { title: "KOS Club" };

/** How many of the member's trips the page lists; the rest are on My trips. */
const TRIPS_SHOWN = 6;

const fmt = (n: number) => n.toLocaleString("en-US");

/** The program in three steps. The numbers are loyalty.ts's, so they change in one place. */
const STEPS = [
  {
    title: "Earn",
    body: `${POINTS_PER_DOLLAR} point for every $1 you pay on a charter. They land once the trip is complete; until then they show as on the way.`,
  },
  {
    title: "Redeem",
    body: SHOW_CREDIT
      ? `Every ${fmt(REDEMPTION.points)} points is $${REDEMPTION.creditDollars} off a future charter. Tell the team when you book and they'll take it off.`
      : "Rewards for your points are on the way. The team will tell you when they open.",
  },
  {
    title: "Keep sailing",
    body: "Your points never expire while your account is active.",
  },
];

/**
 * KOS Club: the member's points and what they're worth, how the program
 * works, and the trips the points came from. Points are worked out from the
 * member's own trips (loyalty.ts), never stored.
 */
export default async function ClubPage() {
  await requireSessionFor("/profile/club");
  const [account, trips] = await Promise.all([getMyAccount(), listMyTrips()]);
  if (!account) redirect("/sign-in");

  const loyalty = summarizeLoyalty(trips);
  // The trips that earn: booked ones (on the way) and completed ones, newest first.
  const earning = trips
    .filter((t) => BOOKED_STAGES.includes(t.stage))
    .sort((a, b) => (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0));
  // The team's month: on the last evening of one, the server is already in the next.
  const since = formatInTimeZone(account.createdAt, TEAM_TIMEZONE, "MMMM yyyy");

  return (
    <div className="space-y-12">
      <PageHeader title="KOS Club" description={`Member since ${since}`} />

      <PointsPanel loyalty={loyalty} />

      <Section id="how-it-works" title="How it works">
        <ol className="grid gap-8 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="border-t border-border pt-4">
              <p className="text-meta font-semibold text-muted-foreground">{i + 1}</p>
              <p className="mt-1 text-body font-semibold">{step.title}</p>
              <p className="mt-1 text-meta text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        id="trip-points"
        title="Points from your trips"
        action={
          earning.length > TRIPS_SHOWN ? (
            <Button asChild variant="link" size="sm">
              <Link href="/profile/trips">All trips</Link>
            </Button>
          ) : null
        }
      >
        {earning.length > 0 ? (
          <TripPointsList trips={earning.slice(0, TRIPS_SHOWN)} />
        ) : (
          <div>
            <p className="text-body text-muted-foreground">
              Your first charter starts your points.
            </p>
            <Button asChild className="mt-4">
              <Link href="/boats/search">Find a boat</Link>
            </Button>
          </div>
        )}
      </Section>

      <p className="text-meta text-muted-foreground">
        Points follow what you paid, so a refund or a cancellation takes them back.
        {SHOW_CREDIT ? " Credit has no cash value." : null}
      </p>
    </div>
  );
}
