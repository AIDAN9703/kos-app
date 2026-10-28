import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** Today's blocks while they load (PORTALS 9.1, States): each has its own. */

const bar = "animate-pulse rounded-full bg-glass-strong";

export function HeroSkeleton() {
  return (
    // Laid out like GlassHero: until the hero is wide enough for the photo beside the words, the
    // real one starts with the photo band (pt-32), so keep its height.
    <section aria-busy className="glass-panel @container/hero">
      <div className="pt-32 @4xl/hero:pt-0">
        <div className="flex flex-col justify-end gap-7 p-5 md:p-9 @4xl/hero:min-h-[300px]">
          <div className="space-y-3">
            <div className={cn(bar, "h-4 w-36")} />
            <div className={cn(bar, "h-12 w-56")} />
          </div>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-[repeat(4,minmax(0,200px))]">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[78px] animate-pulse rounded-2xl bg-glass-strong" />
            ))}
          </div>
        </div>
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
    <GlassPanel title={title} className={cn("gap-4", className)}>
      <div aria-busy className="-mx-5 divide-y divide-glass-border border-y border-glass-border">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-14 items-center gap-3 px-5">
            <div className={cn(bar, "h-6 w-16")} />
            <div className={cn(bar, "h-3.5 w-full max-w-64")} />
          </div>
        ))}
      </div>
    </GlassPanel>
  );
}
