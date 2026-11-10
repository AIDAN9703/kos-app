import type { Metadata } from "next";
import {
  GlassColumns,
  GlassFigure,
  GlassHeader,
  GlassPage,
  GlassPanel,
} from "@/shared/admin/components/glass";
import { ComingUp } from "@/features/owner-dashboard/components/ComingUp";
import { FourWeekOutlook } from "@/features/owner-dashboard/components/FourWeekOutlook";
import { NeedsAttention } from "@/features/owner-dashboard/components/NeedsAttention";
import { NextPayoutPanel } from "@/features/owner-dashboard/components/NextPayoutPanel";
import { NoBoatsYet } from "@/features/owner-dashboard/components/NoBoatsYet";
import { OwnerHero } from "@/features/owner-dashboard/components/OwnerHero";
import { RequestCard } from "@/features/owner-dashboard/components/RequestCard";
import {
  buildOwnerAnalytics,
  chartersWithin,
  nextPayout,
  splitCharters,
} from "@/features/owner-dashboard/owner-analytics";
import { waitingOnYou } from "@/features/owner-dashboard/owner-charter-page";
import { attentionItems, buildOutlook } from "@/features/owner-dashboard/owner-insights";
import {
  getMyBoatProblems,
  getMyBoats,
  getMyCharters,
  getMyOutlookBusy,
  getMyOwnerView,
  getMyRequests,
  requireOwnerPortal,
} from "@/features/owner-dashboard/owner.data";
import { getMyPayoutSetup, getMyPayouts } from "@/features/owner-payouts/owner-payouts.data";

export const metadata: Metadata = { title: "Overview · Owner portal" };

/**
 * The owner's home (PORTALS 9.10): what's waiting on them, and what's next.
 * Time first: the hero, the asks waiting on them, Coming up and the 4-week
 * outlook in the main column; from xl a rail beside it with the next payout
 * (the Owner role), anything that needs attention and the year so far
 * (charters and hours, no money). Money stays on
 * Earnings apart from that one figure, and "You'd earn" and the trip price
 * on a request card.
 */
export default async function OwnerOverviewPage() {
  const session = await requireOwnerPortal();
  const [view, boats, charters, requests, busy, problems] = await Promise.all([
    getMyOwnerView(),
    getMyBoats(),
    getMyCharters(),
    getMyRequests(),
    getMyOutlookBusy(),
    getMyBoatProblems(),
  ]);

  // The signed-in owner's first name; in "Open as owner" it isn't the admin's.
  const firstName = view.viewOnly ? null : session.user.name?.trim().split(/\s+/)[0];
  const title = firstName ? `Welcome back, ${firstName}` : "Welcome back";

  if (boats.length === 0) {
    return (
      <GlassPage width="site">
        <GlassHeader title={title} />
        <NoBoatsYet />
      </GlassPage>
    );
  }

  const now = new Date();
  // How they're paid, a returned payout and the next payout are for the Owner role only.
  const money = view.canSeeMoney
    ? await Promise.all([getMyPayoutSetup(), getMyPayouts()]).then(([setup, payouts]) => ({
        payoutMethodSet: setup.payoutMethod !== null,
        payoutFailed: payouts.history.some((p) => p.status === "FAILED"),
        how: { method: setup.payoutMethod, bankLast4: setup.stripeBankLast4 },
      }))
    : undefined;

  const { upcoming, past } = splitCharters(charters, now);
  const waiting = waitingOnYou(requests);
  const attention = attentionItems(boats, now, money, problems);
  const outlook = buildOutlook(boats, busy, now);
  const payout = money ? nextPayout(charters, now) : null;
  const { kpis, byBoat } = buildOwnerAnalytics(charters, boats, now);
  const chartersThisYear = byBoat.reduce((sum, b) => sum + b.charters, 0);
  const heroPhoto =
    boats.find((b) => b.active && b.mainImage)?.mainImage ??
    boats.find((b) => b.mainImage)?.mainImage ??
    null;

  // The year so far, in time like /profile's stat tiles (sailed or booked, as My boats counts).
  const thisYear =
    chartersThisYear > 0 ? (
      <GlassPanel title={`In ${now.getFullYear()}`} flush>
        <dl className="grid grid-cols-2 divide-x divide-glass-border border-t border-glass-border">
          <GlassFigure
            label={chartersThisYear === 1 ? "Charter" : "Charters"}
            value={chartersThisYear}
          />
          <GlassFigure label="Hours on the water" value={kpis.hoursThisYear} />
        </dl>
      </GlassPanel>
    ) : null;

  const rail =
    payout || attention.length > 0 || thisYear ? (
      <>
        {money ? <NextPayoutPanel next={payout} how={money.how} now={now} /> : null}
        <NeedsAttention items={attention} />
        {thisYear}
      </>
    ) : null;

  return (
    <GlassPage width="site">
      <GlassHeader title={title} />
      <GlassColumns side={rail} sideLabel={rail ? "At a glance" : undefined}>
        <OwnerHero
          photo={heroPhoto}
          next={upcoming[0] ?? null}
          last={past[0] ?? null}
          chartersNext90={chartersWithin(charters, now, 90)}
          openWeekendDays={outlook.openWeekendDays}
          now={now}
        />

        {waiting.length > 0 ? (
          <section aria-labelledby="waiting-h" className="flex flex-col gap-4">
            <h2 id="waiting-h" className="text-[15px] font-semibold tracking-tight text-foreground">
              Waiting on you
            </h2>
            {/* Each request is a panel: 20px between them, as between any two panels. */}
            <div className="flex flex-col gap-5">
              {waiting.map((r) => (
                <RequestCard key={r.tripBoatId} view={r} now={now} readOnly={view.viewOnly} />
              ))}
            </div>
          </section>
        ) : null}

        {/* Hidden while empty: the hero already says nothing is coming up. */}
        <ComingUp charters={upcoming} now={now} />
        <FourWeekOutlook days={outlook.days} boats={outlook.boats} readOnly={view.viewOnly} />
      </GlassColumns>
    </GlassPage>
  );
}
