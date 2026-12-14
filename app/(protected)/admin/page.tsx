import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { BlockBoundary } from "@/features/admin/dashboard/BlockBoundary";
import {
  BrokersBlock,
  CashBlock,
  OwnerPayoutsBlock,
  PerformanceBlock,
  PeriodBlock,
  SourcesBlock,
  UpcomingBlock,
} from "@/features/admin/dashboard/DashboardBlocks";
import {
  FiguresSkeleton,
  PanelSkeleton,
  PerformanceSkeleton,
  PeriodSkeleton,
  SourcesSkeleton,
  UpcomingSkeleton,
} from "@/features/admin/dashboard/DashboardSkeletons";
import { GlassColumns, GlassPage } from "@/shared/admin/components/glass";

export const metadata: Metadata = { title: "Dashboard · Admin" };

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

/** Each block rises in as its data lands, one after another; still for reduced motion. */
const rise =
  "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:fill-mode-both motion-safe:duration-500";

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
 * The dashboard (PORTALS 9.1). The header row picks the period (Month ·
 * Year · All time, the steps, the regions), the same ?period and ?region
 * as Money > Financials. Under it, the main column is the period's:
 * Performance, where bookings come from and broker commissions. The side
 * isn't: upcoming trips from today, cash and owner payouts as they stand,
 * every region's (saying so when a region is picked).
 * One column below xl. Each block loads, and fails, on its own.
 */
export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { period, region } = await searchParams;
  const params = { period, region };
  return (
    <GlassPage>
      <h1 className="sr-only">Dashboard</h1>
      <div className="flex w-full flex-col gap-5">
        <Block title="Period" delay="" fallback={<PeriodSkeleton />}>
          <PeriodBlock params={params} />
        </Block>

        <GlassColumns
          split="7/5"
          sideLabel="Right now"
          side={
            <>
              <Block title="Upcoming trips" delay="delay-100" fallback={<UpcomingSkeleton />}>
                <UpcomingBlock />
              </Block>
              <Block
                title="Cash position"
                delay="delay-200"
                fallback={<FiguresSkeleton title="Cash position" />}
              >
                <CashBlock params={params} />
              </Block>
              <Block
                title="Owner payouts"
                delay="delay-300"
                fallback={<PanelSkeleton title="Owner payouts" rows={5} />}
              >
                <OwnerPayoutsBlock params={params} />
              </Block>
            </>
          }
        >
          <Block title="Performance" delay="delay-75" fallback={<PerformanceSkeleton />}>
            <PerformanceBlock params={params} />
          </Block>
          <Block title="Where bookings come from" delay="delay-150" fallback={<SourcesSkeleton />}>
            <SourcesBlock params={params} />
          </Block>
          <Block
            title="Broker commissions"
            delay="delay-200"
            fallback={<PanelSkeleton title="Broker commissions" rows={4} />}
          >
            <BrokersBlock params={params} />
          </Block>
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
