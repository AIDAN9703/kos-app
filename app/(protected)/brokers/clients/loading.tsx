import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";

const SKELETON = "animate-pulse rounded-full bg-glass-inset";

/** Clients loading: the title, then the rows. */
export default function BrokerClientsLoading() {
  return (
    <GlassPage>
      <div role="status" aria-label="Loading your clients" className="flex flex-col gap-5">
        <div className={`${SKELETON} h-8 w-32`} />
        <GlassPanel flush>
          <div className="divide-y divide-glass-border">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="flex items-center gap-4 px-5 py-4">
                <div className="flex flex-col gap-2">
                  <div className={`${SKELETON} h-4 w-40`} />
                  <div className={`${SKELETON} h-3 w-56`} />
                </div>
                <div className={`${SKELETON} ml-auto h-4 w-24`} />
              </div>
            ))}
          </div>
        </GlassPanel>
      </div>
    </GlassPage>
  );
}
