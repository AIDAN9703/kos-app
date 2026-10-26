import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";

const SKELETON = "animate-pulse rounded-full bg-glass-inset";

/** The Calendar's skeleton (PORTALS 9.5): the Find bar, then a grid of boats by days. */
export default function CalendarLoading() {
  return (
    <GlassPage compact>
      <div role="status" aria-label="Loading the calendar" className="flex flex-col gap-4">
        <GlassPanel className="gap-5 p-5 md:p-6">
          <div className={`${SKELETON} h-6 w-44`} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:flex">
            {["lg:w-52", "lg:w-44", "lg:w-80", "lg:w-48"].map((w) => (
              <div key={w} className={`${SKELETON} h-11 ${w}`} />
            ))}
          </div>
        </GlassPanel>
        <GlassPanel className="gap-3 p-5">
          {Array.from({ length: 6 }, (_, row) => (
            <div key={row} className="grid grid-cols-[120px_repeat(7,minmax(0,1fr))] items-center gap-1.5">
              <span className="flex items-center gap-2">
                <span className="size-7 animate-pulse rounded-lg bg-glass-inset" />
                <span className={`${SKELETON} h-2.5 flex-1`} />
              </span>
              {Array.from({ length: 7 }, (_, col) => (
                <span key={col} className={row === 0 ? `${SKELETON} h-2.5` : "h-10 animate-pulse rounded-xl bg-glass-inset"} />
              ))}
            </div>
          ))}
        </GlassPanel>
      </div>
    </GlassPage>
  );
}
