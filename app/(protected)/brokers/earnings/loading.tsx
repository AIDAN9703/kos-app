import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";

const SKELETON = "animate-pulse rounded-full bg-glass-inset";

/** Earnings loading: the three figures in their panel, then the trips. */
export default function BrokerEarningsLoading() {
  return (
    <GlassPage compact>
      <div role="status" aria-label="Loading your earnings" className="flex flex-col gap-5">
        <div className={`${SKELETON} h-8 w-32`} />
        <GlassPanel className="gap-0 p-0">
          <div className="grid grid-cols-1 divide-y divide-glass-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {["owed", "paid", "rate"].map((k) => (
              <div key={k} className="flex flex-col gap-2 px-5 py-4 md:px-6">
                <div className={`${SKELETON} h-3.5 w-24`} />
                <div className={`${SKELETON} h-6 w-28`} />
                <div className={`${SKELETON} h-3.5 w-32`} />
              </div>
            ))}
          </div>
        </GlassPanel>
        <GlassPanel className="gap-4">
          <div className={`${SKELETON} h-4 w-16`} />
          <div className="-mx-5 divide-y divide-glass-border border-y border-glass-border">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex items-center gap-4 px-5 py-4">
                <div className={`${SKELETON} h-4 w-40`} />
                <div className={`${SKELETON} ml-auto h-4 w-20`} />
              </div>
            ))}
          </div>
        </GlassPanel>
      </div>
    </GlassPage>
  );
}
