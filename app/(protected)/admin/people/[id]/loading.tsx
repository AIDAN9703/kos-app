import { GlassColumns, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** A pulsing placeholder; `className` gives its size and shape. */
function Bar({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-full bg-glass-inset", className)} />;
}

/**
 * The person page's shape while it loads (its own, so the People list's
 * doesn't flash): the header with the name, its chips, the buttons row on
 * the right (New trip and ⋯, as most people have) and the contact line along
 * the bottom, then Details on the left and Activity on the right (first on a
 * phone).
 */
export default function PersonLoading() {
  return (
    <GlassPage>
      <div aria-busy className="flex flex-col gap-5">
        <div className="glass-panel overflow-hidden">
          <div className="flex flex-col gap-5 p-5">
            <div className="flex items-start gap-3 md:gap-4">
              <Bar className="size-10 shrink-0" />
              <Bar className="hidden size-14 shrink-0 sm:block md:size-16" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <Bar className="h-9 w-56 max-w-full md:h-10" />
                  <div className="flex basis-full gap-1 sm:basis-auto">
                    <Bar className="h-5 w-14" />
                    <Bar className="h-5 w-16" />
                  </div>
                </div>
                <Bar className="h-5 w-full max-w-60" />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Bar className="h-11 min-w-0 flex-1 sm:w-48 sm:flex-none" />
              <Bar className="size-11 shrink-0" />
            </div>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-glass-border px-5 py-3.5">
            <Bar className="h-4 w-52" />
            <Bar className="h-4 w-32" />
          </div>
        </div>
        <GlassColumns
          split="7/5"
          sideFirst
          side={
            <GlassPanel title="Activity">
              <Bar className="h-64 rounded-2xl" />
            </GlassPanel>
          }
        >
          <GlassPanel title="Details">
            <Bar className="h-40 rounded-2xl" />
          </GlassPanel>
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
