import { GlassColumns, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** A pulsing placeholder; `className` gives its size and shape. */
function Bar({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-full bg-glass-inset", className)} />;
}

/** One field's shape: its label over the control. */
function FieldBar({ tall = false }: { tall?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Bar className="h-3.5 w-24" />
      <Bar className={tall ? "h-56 w-full rounded-2xl" : "h-11 w-full rounded-2xl"} />
    </div>
  );
}

/**
 * A campaign's own skeleton, so the Campaigns list's doesn't flash while it
 * loads (it has no rail, as CampaignEditor): the title row with its back
 * arrow, the status and the buttons, then the form on the left and the
 * preview on the right, in the editor's 7/5 columns.
 */
export default function CampaignLoading() {
  return (
    <GlassPage>
      <div aria-busy className="mb-5 flex min-h-10 flex-wrap items-center gap-4">
        <Bar className="size-10 shrink-0 bg-glass-strong" />
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-2">
          <Bar className="h-7 w-56 max-w-full bg-glass-strong" />
          <Bar className="h-5 w-28" />
        </div>
        <div className="flex gap-2">
          <Bar className="h-10 w-28 bg-glass-strong" />
          <Bar className="h-10 w-24 bg-glass-strong max-sm:hidden" />
          <Bar className="h-10 w-24 bg-glass-strong" />
        </div>
      </div>
      <GlassColumns
        split="7/5"
        sideLabel="Preview"
        side={
          <GlassPanel flush>
            <div className="flex items-center justify-between gap-3 border-b border-glass-border px-5 py-3">
              <div className="flex min-w-0 flex-col gap-1.5">
                <Bar className="h-3 w-40" />
                <Bar className="h-4 w-56 max-w-full" />
              </div>
              <Bar className="h-8 w-36" />
            </div>
            <div className="h-[620px] animate-pulse bg-glass-inset" />
          </GlassPanel>
        }
      >
        <GlassPanel>
          <div className="flex flex-col gap-5">
            <FieldBar />
            <div className="flex flex-col gap-4 border-t border-glass-border pt-5">
              <FieldBar />
              <FieldBar />
              <FieldBar />
            </div>
            <div className="flex flex-col gap-4 border-t border-glass-border pt-5">
              <FieldBar />
              <FieldBar tall />
            </div>
          </div>
        </GlassPanel>
      </GlassColumns>
    </GlassPage>
  );
}
