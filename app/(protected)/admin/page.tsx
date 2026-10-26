import { Suspense } from "react";
import { BlockBoundary } from "@/features/admin/dashboard/BlockBoundary";
import {
  HeroBlock,
  NeedsYouBlock,
  NextSevenDaysBlock,
  RecentMoneyBlock,
} from "@/features/admin/dashboard/TodayBlocks";
import { HeroSkeleton, PanelSkeleton } from "@/features/admin/dashboard/TodaySkeletons";
import { GlassPage } from "@/shared/admin/components/glass";

export const dynamic = "force-dynamic";

/** Each block rises in on load, one after another. */
const rise = "animate-in fade-in-0 slide-in-from-bottom-2 fill-mode-both duration-500";

/** Recent money runs the left column's height on wide screens, scrolling inside. */
const rail = "xl:absolute xl:inset-0";

/**
 * Today (PORTALS 9.1): what needs a person now, and what's on the water
 * this week. The hero over the fleet photo; below it, Needs you and Next 7
 * days on the left, Recent money on the right (8/4 at xl, one column below).
 * Each block loads, and fails, on its own.
 */
export default function AdminTodayPage() {
  return (
    <GlassPage compact>
      <div className="flex w-full flex-col gap-5 pb-10">
        <div className={rise}>
          <BlockBoundary title="Booked this month">
            <Suspense fallback={<HeroSkeleton />}>
              <HeroBlock />
            </Suspense>
          </BlockBoundary>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
          <div className="flex min-w-0 flex-col gap-5">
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
          </div>

          <div className={`${rise} relative min-w-0 delay-150 xl:min-h-[420px]`}>
            <BlockBoundary title="Recent money" className={rail}>
              <Suspense fallback={<PanelSkeleton title="Recent money" rows={8} className={rail} />}>
                <RecentMoneyBlock className={rail} />
              </Suspense>
            </BlockBoundary>
          </div>
        </div>
      </div>
    </GlassPage>
  );
}
