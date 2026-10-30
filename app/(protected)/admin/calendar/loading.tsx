import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";

const SKELETON = "animate-pulse rounded-full bg-glass-inset";

/** The Calendar's skeleton (PORTALS 9.5): the Find bar, then a grid of boats by days. */
export default function CalendarLoading() {
  return (
    <GlassPage>
      <div role="status" aria-label="Loading the calendar" className="flex flex-col gap-5">
        <div className={`${SKELETON} h-8 w-36`} />
        <GlassPanel>
          <div className={`${SKELETON} h-5 w-40`} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:flex">
            {["lg:w-52", "lg:w-44", "lg:w-[30rem]", "lg:w-48"].map((w) => (
              // The fields' height and corners.
              <div key={w} className={`h-10 animate-pulse rounded-xl bg-glass-inset ${w}`} />
            ))}
          </div>
        </GlassPanel>
        <GlassPanel flush>
          <div className="flex items-center gap-2 px-5 pt-5 pb-4">
            <div className="size-9 animate-pulse rounded-full bg-glass-inset" />
            <div className="size-9 animate-pulse rounded-full bg-glass-inset" />
            <div className={`${SKELETON} ml-2 h-5 w-36`} />
          </div>
          {Array.from({ length: 6 }, (_, row) => (
            <div
              key={row}
              className="grid grid-cols-[240px_repeat(7,minmax(0,1fr))] items-center border-t border-glass-border"
            >
              <span className="flex h-16 items-center gap-3 pr-3 pl-5">
                <span className="size-9 animate-pulse rounded-xl bg-glass-inset" />
                <span className={`${SKELETON} h-2.5 flex-1`} />
              </span>
              {Array.from({ length: 7 }, (_, col) => (
                <span
                  key={col}
                  className="flex h-16 items-center justify-center border-l border-glass-border"
                >
                  {row === 0 ? <span className={`${SKELETON} h-2.5 w-10`} /> : null}
                </span>
              ))}
            </div>
          ))}
        </GlassPanel>
      </div>
    </GlassPage>
  );
}
