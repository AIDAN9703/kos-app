import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** The dashboard's blocks while they load (PORTALS 9.1, States): each laid out like the real one. */

const bar = "animate-pulse rounded-full bg-glass-strong";
const block = "animate-pulse rounded-2xl bg-glass-strong";

/** The header row: the period's words with their steps, the pickers on the right. */
export function PeriodSkeleton() {
  return (
    <div aria-busy className="flex flex-wrap items-center justify-between gap-3">
      <div className={cn(bar, "h-9 w-56")} />
      <div className={cn(bar, "h-10 w-64")} />
    </div>
  );
}

/** The four figure tabs (FigureTabs): two by two, four across from 44rem. Inside an @container. */
function TabsSkeleton({ figure = "w-28" }: { figure?: string }) {
  return (
    <div className="grid grid-cols-2 border-y border-glass-border @[44rem]:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div
          key={i}
          className={cn(
            "flex h-[86px] flex-col gap-3 border-glass-border px-5 pt-4",
            i % 2 === 0 && "border-r",
            i === 1 && "@[44rem]:border-r",
            i < 2 && "@max-[44rem]:border-b"
          )}
        >
          <div className={cn(bar, "h-3 w-16")} />
          <div className={cn(bar, "h-6", figure)} />
        </div>
      ))}
    </div>
  );
}

/** Performance: the four tabs, the chart and its key, then the payments heading, bar and five figures. */
export function PerformanceSkeleton() {
  return (
    <GlassPanel title="Performance" flush>
      <div aria-busy className="@container">
        <TabsSkeleton />
        <div className="px-5 pt-4 pb-3">
          <div className={cn(block, "h-56 rounded-xl sm:h-60")} />
          <div className={cn(bar, "mt-3 h-3 w-64")} />
        </div>
        <div className="border-t border-glass-border px-5 pt-4">
          <div className={cn(bar, "h-3.5 w-48")} />
          <div className={cn(bar, "mt-4 h-2")} />
        </div>
        <div className="grid grid-cols-2 @[56rem]:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <div
              key={i}
              className={cn("flex flex-col gap-2 px-5 py-4", i === 0 && "@max-[56rem]:col-span-2")}
            >
              <div className={cn(bar, "h-3 w-20")} />
              <div className={cn(bar, "h-5 w-24")} />
            </div>
          ))}
        </div>
      </div>
    </GlassPanel>
  );
}

/** Where bookings come from: the donut beside six ranked rows, stacked on a phone as the panel is. */
export function SourcesSkeleton() {
  return (
    <GlassPanel title="Where bookings come from">
      <div
        aria-busy
        className="grid items-center gap-5 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-7"
      >
        <div className="mx-auto size-44 animate-pulse rounded-full border-[33px] border-glass-strong sm:size-[200px] sm:border-[38px]" />
        <div className="grid gap-3.5 py-1">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className={cn(bar, "size-2.5 rounded-[3px]")} />
              <div className={cn(bar, "h-3.5 w-24")} />
              <div className={cn(bar, "ml-auto h-3.5 w-20")} />
            </div>
          ))}
        </div>
      </div>
    </GlassPanel>
  );
}

/** A panel's title over hairline rows that run to its foot, as the loaded panels do. */
export function PanelSkeleton({ title, rows }: { title: string; rows: number }) {
  return (
    <GlassPanel title={title} flush>
      <div aria-busy className="divide-y divide-glass-border border-t border-glass-border">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-11 items-center gap-3 px-5">
            <div className={cn(bar, "h-3.5 w-full max-w-48")} />
            <div className={cn(bar, "ml-auto h-3.5 w-16")} />
          </div>
        ))}
      </div>
    </GlassPanel>
  );
}

/** Upcoming trips: the four tabs, the strip, then rows with their photo, two lines and the chips. */
export function UpcomingSkeleton() {
  return (
    <GlassPanel title="Upcoming trips" flush>
      <div aria-busy className="@container">
        <TabsSkeleton figure="w-12" />
        <div className="px-5 pt-4 pb-4">
          <div className={cn(block, "h-[94px] rounded-lg")} />
        </div>
        <div className="divide-y divide-glass-border border-t border-glass-border">
          {Array.from({ length: 5 }, (_, i) => (
            <div
              key={i}
              className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 px-5 py-3"
            >
              <div className={cn(block, "row-span-2 size-10 rounded-xl")} />
              <div className={cn(bar, "h-3.5 w-56")} />
              <div className={cn(bar, "h-3 w-40")} />
              <div
                className={cn(bar, "col-start-2 h-6 w-64 max-sm:col-span-2 max-sm:col-start-1")}
              />
            </div>
          ))}
        </div>
      </div>
    </GlassPanel>
  );
}

/** Trips: the title and its count, then the chart and its key. */
export function TripsSkeleton() {
  return (
    <GlassPanel title="Trips">
      <div aria-busy>
        <div className={cn(block, "h-56 rounded-xl sm:h-60")} />
        <div className={cn(bar, "mt-3 h-3 w-48")} />
      </div>
    </GlassPanel>
  );
}

/** Cash position: four figures, two by two. */
export function FiguresSkeleton({ title }: { title: string }) {
  return (
    <GlassPanel title={title} flush>
      <div aria-busy className="grid grid-cols-2 border-t border-glass-border">
        {Array.from({ length: 4 }, (_, i) => (
          <div
            key={i}
            className={cn(
              "flex flex-col gap-2 px-5 py-4",
              i % 2 === 0 && "border-r border-glass-border",
              i < 2 && "border-b border-glass-border"
            )}
          >
            <div className={cn(bar, "h-3 w-28")} />
            <div className={cn(bar, "h-6 w-24")} />
          </div>
        ))}
      </div>
    </GlassPanel>
  );
}
