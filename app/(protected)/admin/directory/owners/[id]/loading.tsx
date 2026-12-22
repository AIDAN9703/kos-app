import { GlassColumns, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** A pulsing placeholder; `className` gives its size and shape. */
function Bar({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-full bg-glass-inset", className)} />;
}

/**
 * The owner face's shape while it loads (its own, so the Directory list's
 * doesn't flash): the header with the name, its "Owner account" tag beside
 * it, Open as owner on the right and the contact line along the bottom, then
 * Boats on the left and Team on the right.
 */
export default function OwnerLoading() {
  return (
    <GlassPage>
      <div aria-busy className="flex flex-col gap-5">
        <div className="glass-panel overflow-hidden">
          <div className="flex flex-col gap-5 p-5">
            <div className="flex items-start gap-3 md:gap-4">
              <Bar className="size-10 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <Bar className="h-9 w-56 max-w-full md:h-10" />
                  <div className="flex basis-full sm:basis-auto">
                    <Bar className="h-5 w-28" />
                  </div>
                </div>
                <Bar className="h-5 w-full max-w-72" />
              </div>
            </div>
            <div className="flex justify-end">
              <Bar className="h-11 w-36" />
            </div>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-glass-border px-5 py-3.5">
            <Bar className="h-4 w-52" />
            <Bar className="h-4 w-32" />
          </div>
        </div>
        <GlassColumns
          split="7/5"
          side={
            <GlassPanel title="Team">
              <Bar className="h-40 rounded-2xl" />
            </GlassPanel>
          }
        >
          <GlassPanel title="Boats">
            <Bar className="h-48 rounded-2xl" />
          </GlassPanel>
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
