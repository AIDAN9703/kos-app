import { GlassPage } from "@/shared/admin/components/glass";
import { ComingUp } from "@/features/owner-dashboard/components/ComingUp";
import { FourWeekOutlook } from "@/features/owner-dashboard/components/FourWeekOutlook";
import { NeedsAttention } from "@/features/owner-dashboard/components/NeedsAttention";
import { NoBoatsYet } from "@/features/owner-dashboard/components/NoBoatsYet";
import { OwnerHero } from "@/features/owner-dashboard/components/OwnerHero";
import { RequestCard } from "@/features/owner-dashboard/components/RequestCard";
import { chartersWithin, splitCharters } from "@/features/owner-dashboard/owner-analytics";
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

/**
 * The owner's home (PORTALS 9.10): what's waiting on them, and what's next.
 * Time first, no money stats (those live on Earnings); the only money is
 * "You'd earn" on a request card, for the Owner role. One column.
 */
export default async function OwnerOverviewPage() {
  await requireOwnerPortal();
  const [view, boats, charters, requests, busy, problems] = await Promise.all([
    getMyOwnerView(),
    getMyBoats(),
    getMyCharters(),
    getMyRequests(),
    getMyOutlookBusy(),
    getMyBoatProblems(),
  ]);

  if (boats.length === 0) {
    return (
      <GlassPage compact>
        <NoBoatsYet />
      </GlassPage>
    );
  }

  // How they're paid, and a returned payout, are problems for the Owner role only.
  const money = view.canSeeMoney
    ? await Promise.all([getMyPayoutSetup(), getMyPayouts()]).then(([setup, payouts]) => ({
        payoutMethodSet: setup.payoutMethod !== null,
        payoutFailed: payouts.history.some((p) => p.status === "FAILED"),
      }))
    : undefined;

  const now = new Date();
  const { upcoming } = splitCharters(charters, now);
  const waiting = waitingOnYou(requests);
  const attention = attentionItems(boats, now, money, problems);
  const outlook = buildOutlook(boats, busy, now);
  const heroPhoto =
    boats.find((b) => b.active && b.mainImage)?.mainImage ??
    boats.find((b) => b.mainImage)?.mainImage ??
    null;

  return (
    <GlassPage compact>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <OwnerHero
          photo={heroPhoto}
          next={upcoming[0] ?? null}
          chartersNext90={chartersWithin(charters, now, 90)}
          openWeekendDays={outlook.openWeekendDays}
        />

        {waiting.length > 0 ? (
          <section aria-labelledby="waiting-h" className="flex flex-col gap-2.5">
            <h2
              id="waiting-h"
              className="px-1 pt-1 text-[15px] font-semibold tracking-tight text-foreground"
            >
              Waiting on you
            </h2>
            {waiting.map((r) => (
              <RequestCard key={r.tripBoatId} view={r} now={now} />
            ))}
          </section>
        ) : null}

        <ComingUp charters={upcoming} />
        <NeedsAttention items={attention} />
        <FourWeekOutlook days={outlook.days} boats={outlook.boats} />
      </div>
    </GlassPage>
  );
}
