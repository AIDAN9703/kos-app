import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Fragment, Suspense, type ReactNode } from "react";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { BlockBoundary } from "@/features/admin/dashboard/BlockBoundary";
import {
  BrokersBlock,
  CashBlock,
  OwnerPayoutsBlock,
  PerformanceBlock,
  PeriodBlock,
  SourcesBlock,
  TripsBlock,
  UpcomingBlock,
} from "@/features/admin/dashboard/DashboardBlocks";
import {
  FiguresSkeleton,
  PanelSkeleton,
  PerformanceSkeleton,
  PeriodSkeleton,
  SourcesSkeleton,
  TripsSkeleton,
  UpcomingSkeleton,
} from "@/features/admin/dashboard/DashboardSkeletons";
import { getMoneyView } from "@/features/reports/dashboard.data";
import { blocksFor, type DashboardBlock } from "@/features/reports/domain/dashboard-plan";
import { GlassColumns, GlassPage } from "@/shared/admin/components/glass";
import { adminHomeFor } from "@/shared/lib/constants/navigation-data";
import { can, mayOpenPage, requireStaffPortal } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Dashboard · Admin" };

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

/** Each block rises in as its data lands, one after another; still for reduced motion. */
const rise =
  "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:fill-mode-both motion-safe:duration-500";

/** The rise's stagger, in the page's order: row 2's side, then row 3's main column and side. */
const SIDE_DELAYS = ["delay-100", "delay-150"] as const;
const PERIOD_MAIN_DELAYS = ["delay-200", "delay-300"] as const;
const PERIOD_SIDE_DELAYS = ["delay-200"] as const;

/** One block: loads behind its skeleton, rises in after `delay` once loaded, and fails on its own. */
function Block({
  title,
  delay,
  fallback,
  children,
}: {
  title: string;
  delay: string;
  fallback: ReactNode;
  children: ReactNode;
}) {
  return (
    <BlockBoundary title={title}>
      <Suspense fallback={fallback}>
        <div className={`${rise} ${delay}`}>{children}</div>
      </Suspense>
    </BlockBoundary>
  );
}

/**
 * The dashboard (PORTALS 9.1). One page for everyone in the admin who works
 * every trip; what it holds follows the viewer's money permissions and the
 * Hide money switch (getMoneyView, blocksFor):
 * 1. The period row: the period's words with ‹ › steps, Month · Year · All
 *    time and the regions (the same ?period and ?region as Money >
 *    Financials), and Hide money at its end for someone who sees the money.
 * 2. Upcoming trips from today (Luke's Charter Dash, four tabs), and beside
 *    it, with money: Cash position and Owner payouts ("Right now", every
 *    region's); without: the Trips chart and Where bookings come from.
 * 3. With money only: Performance and Broker commissions, Where bookings
 *    come from beside them.
 * A block the plan leaves out isn't mounted, so its door never runs: with
 * money hidden, or for Operations, no money is read and none reaches the
 * page. One column below xl. Each block loads, and fails, on its own.
 *
 * It's where the admin starts for admins, super admins, Operations and
 * Finance (ADMIN_PAGE_ACCESS.dashboard: every trip). A role without it
 * (Marketing) is sent on to its own first page (adminHomeFor: Marketing >
 * Campaigns), as the proxy does on the way in; one with no page at all to
 * /403.
 */
export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user } = await requireStaffPortal();
  if (!mayOpenPage(user, ADMIN_PAGE_ACCESS.dashboard)) {
    const home = adminHomeFor((request) => can(user, request));
    redirect(home && home.href !== "/admin" ? home.href : "/403");
  }
  const view = await getMoneyView();
  const plan = blocksFor(view);
  const { period, region } = await searchParams;
  const params = { period, region };

  /** Each block the plan can list, mounted only when it does. */
  const block: Record<DashboardBlock, (delay: string) => ReactNode> = {
    cash: (delay) => (
      <Block
        title="Cash position"
        delay={delay}
        fallback={<FiguresSkeleton title="Cash position" />}
      >
        <CashBlock params={params} />
      </Block>
    ),
    ownerPayouts: (delay) => (
      <Block
        title="Owner payouts"
        delay={delay}
        fallback={<PanelSkeleton title="Owner payouts" rows={5} />}
      >
        <OwnerPayoutsBlock params={params} />
      </Block>
    ),
    trips: (delay) => (
      <Block title="Trips" delay={delay} fallback={<TripsSkeleton />}>
        <TripsBlock params={params} />
      </Block>
    ),
    sources: (delay) => (
      <Block title="Where bookings come from" delay={delay} fallback={<SourcesSkeleton />}>
        <SourcesBlock params={params} />
      </Block>
    ),
    performance: (delay) => (
      <Block title="Performance" delay={delay} fallback={<PerformanceSkeleton />}>
        <PerformanceBlock params={params} />
      </Block>
    ),
    brokers: (delay) => (
      <Block
        title="Broker commissions"
        delay={delay}
        fallback={<PanelSkeleton title="Broker commissions" rows={4} />}
      >
        <BrokersBlock params={params} />
      </Block>
    ),
  };
  const mount = (blocks: DashboardBlock[], delays: readonly string[]) =>
    blocks.map((b, i) => (
      <Fragment key={b}>{block[b](delays[i] ?? delays[delays.length - 1])}</Fragment>
    ));

  return (
    <GlassPage>
      <h1 className="sr-only">Dashboard</h1>
      <div className="flex w-full flex-col gap-5">
        <Block title="Period" delay="" fallback={<PeriodSkeleton />}>
          <PeriodBlock params={params} showSwitch={plan.hideMoneySwitch} hidden={view.hidden} />
        </Block>

        <GlassColumns
          split="7/5"
          sideLabel={plan.side.label}
          side={<>{mount(plan.side.blocks, SIDE_DELAYS)}</>}
        >
          <Block title="Upcoming trips" delay="delay-75" fallback={<UpcomingSkeleton />}>
            <UpcomingBlock />
          </Block>
        </GlassColumns>

        {plan.period ? (
          <GlassColumns split="7/5" side={<>{mount(plan.period.side, PERIOD_SIDE_DELAYS)}</>}>
            {mount(plan.period.main, PERIOD_MAIN_DELAYS)}
          </GlassColumns>
        ) : null}
      </div>
    </GlassPage>
  );
}
