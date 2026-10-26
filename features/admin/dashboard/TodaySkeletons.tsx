import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** Today's blocks while they load (PORTALS 9.1, States): each has its own. */

const bar = "animate-pulse rounded-full bg-glass-strong";

export function HeroSkeleton() {
  return (
    <section
      aria-busy
      className="glass-panel flex flex-col justify-end gap-7 p-5 md:min-h-[300px] md:p-9"
    >
      <div className="space-y-3">
        <div className={cn(bar, "h-4 w-36")} />
        <div className={cn(bar, "h-12 w-56")} />
      </div>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-[repeat(4,minmax(0,200px))]">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[78px] animate-pulse rounded-2xl bg-glass-strong" />
        ))}
      </div>
    </section>
  );
}

export function PanelSkeleton({
  title,
  rows,
  className,
}: {
  title: string;
  rows: number;
  className?: string;
}) {
  return (
    <GlassPanel title={title} className={cn("gap-3 p-5 md:p-6", className)}>
      <div aria-busy className="flex flex-col gap-2">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="h-14 animate-pulse rounded-2xl bg-glass-inset" />
        ))}
      </div>
    </GlassPanel>
  );
}
