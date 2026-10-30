import type { Metadata } from "next";
import { Suspense } from "react";
import { BlockBoundary } from "@/features/admin/dashboard/BlockBoundary";
import {
  HeroBlock,
  NeedsYouBlock,
  NextSevenDaysBlock,
  RecentMoneyBlock,
} from "@/features/admin/dashboard/TodayBlocks";
import { HeroSkeleton, PanelSkeleton } from "@/features/admin/dashboard/TodaySkeletons";
import { GlassColumns, GlassPage } from "@/shared/admin/components/glass";

export const metadata: Metadata = { title: "Today · Admin" };

export const dynamic = "force-dynamic";

/** Each block rises in on load, one after another. */
const rise = "animate-in fade-in-0 slide-in-from-bottom-2 fill-mode-both duration-500";

/**
 * Today (PORTALS 9.1): what needs a person now, and what's on the water
 * this week. The hero over the fleet photo; below it, Needs you and Next 7
 * days in the main column and Recent money beside them (GlassColumns: two
 * stacks of their own height, one column below xl). Each block loads, and
 * fails, on its own.
 */
export default function AdminTodayPage() {
  return (
    <GlassPage>
      <div className="flex w-full flex-col gap-5">
        <div className={rise}>
          <BlockBoundary title="Booked this month">
            <Suspense fallback={<HeroSkeleton />}>
              <HeroBlock />
            </Suspense>
          </BlockBoundary>
        </div>

        <GlassColumns
          sideLabel="Recent money"
          side={
            <div className={`${rise} delay-150`}>
              <BlockBoundary title="Recent money">
                <Suspense fallback={<PanelSkeleton title="Recent money" rows={8} />}>
                  <RecentMoneyBlock />
                </Suspense>
              </BlockBoundary>
            </div>
          }
        >
          <div className={`${rise} delay-100`}>
            <BlockBoundary title="Needs you">
              <Suspense fallback={<PanelSkeleton title="Needs you" rows={4} />}>
                <NeedsYouBlock />
              </Suspense>
            </BlockBoundary>
          </div>
          <div className={`${rise} delay-200`}>
            <BlockBoundary title="Next 7 days">
              <Suspense fallback={<PanelSkeleton title="Next 7 days" rows={3} />}>
                <NextSevenDaysBlock />
              </Suspense>
            </BlockBoundary>
          </div>
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
