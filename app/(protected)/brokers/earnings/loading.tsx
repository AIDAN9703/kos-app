import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";

const SKELETON = "animate-pulse rounded-full bg-glass-inset";

/** Earnings loading: the headline and its two figures, then the trips. */
export default function BrokerEarningsLoading() {
  return (
    <GlassPage>
      <div role="status" aria-label="Loading your earnings" className="flex flex-col gap-5">
        <div className={`${SKELETON} h-8 w-32`} />
        <GlassPanel flush className="sm:flex-row">
          <div className="flex flex-col gap-2 p-5 sm:flex-1 md:px-6">
            <div className={`${SKELETON} h-3.5 w-24`} />
            <div className={`${SKELETON} h-9 w-40`} />
            <div className={`${SKELETON} h-3.5 w-32`} />
          </div>
          <div className="grid grid-cols-2 divide-x divide-glass-border border-t border-glass-border sm:border-t-0 sm:border-l">
            {["paid", "rate"].map((k) => (
              <div
                key={k}
                className="flex flex-col justify-center gap-2 px-5 py-4 md:min-w-48 md:px-6"
              >
                <div className={`${SKELETON} h-3.5 w-24`} />
                <div className={`${SKELETON} h-6 w-28`} />
              </div>
            ))}
          </div>
        </GlassPanel>
        <GlassPanel flush>
          <div className="px-5 pt-5 pb-4">
            <div className={`${SKELETON} h-4 w-16`} />
          </div>
          <div className="divide-y divide-glass-border border-t border-glass-border">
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
