import { GlassColumns, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** A pulsing placeholder; `className` gives its size and shape. */
function Bar({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-full bg-glass-inset", className)} />;
}

/** The person page's shape while it loads (its own, so the People list's doesn't flash). */
export default function PersonLoading() {
  return (
    <GlassPage>
      <div aria-busy className="flex flex-col gap-5">
        <div className="glass-panel flex flex-col gap-5 p-5">
          <div className="flex items-start gap-3 md:gap-4">
            <Bar className="size-10 shrink-0" />
            <Bar className="hidden size-14 shrink-0 sm:block md:size-16" />
            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <Bar className="h-5 w-40" />
              <Bar className="h-9 w-full max-w-72" />
              <Bar className="h-4 w-full max-w-60" />
            </div>
          </div>
          <Bar className="h-11 w-28" />
        </div>
        <GlassColumns
          split="7/5"
          side={
            <GlassPanel title="Details">
              <Bar className="h-40 rounded-2xl" />
            </GlassPanel>
          }
        >
          <GlassPanel title="Trips">
            <Bar className="h-48 rounded-2xl" />
          </GlassPanel>
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
