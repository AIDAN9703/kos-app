import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";

const SKELETON = "animate-pulse rounded-full bg-glass-inset";

/** Earnings loading: the three figures, then the trips. */
export default function BrokerEarningsLoading() {
  return (
    <GlassPage>
      <div role="status" aria-label="Loading your earnings" className="flex flex-col gap-4">
        <div className={`${SKELETON} mb-4 h-7 w-32`} />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {["owed", "paid", "rate"].map((k) => (
            <GlassPanel key={k} className="gap-2.5 p-5">
              <div className={`${SKELETON} h-3 w-24`} />
              <div className={`${SKELETON} h-8 w-32`} />
              <div className={`${SKELETON} h-3 w-36`} />
            </GlassPanel>
          ))}
        </div>
        <GlassPanel className="gap-2 p-4 sm:p-6">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl bg-glass-inset" />
          ))}
        </GlassPanel>
      </div>
    </GlassPage>
  );
}
