import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { GlassColumns, GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";

/** A pulsing placeholder; `className` gives its size and shape. */
function Bar({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-full bg-glass-inset", className)} />;
}

/**
 * Campaigns loading: the Marketing rail, the title and New campaign stay put
 * while the campaigns load, in the page's columns: the table's rows on the
 * left, the Mailing list numbers and the Sender on the right.
 */
export default function CampaignsLoading() {
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader
          title="Campaigns"
          actions={<div className="h-10 w-10 animate-pulse rounded-full bg-glass-strong sm:w-40" />}
        />
        <GlassColumns
          sideLabel="Mailing list and sender"
          side={
            <>
              <GlassPanel title="Mailing list" flush>
                <div className="grid grid-cols-2 border-t border-glass-border">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="flex flex-col gap-2 border-glass-border px-5 py-4 even:border-l [&:nth-child(n+3)]:border-t"
                    >
                      <Bar className="h-3 w-20" />
                      <Bar className="h-6 w-14" />
                    </div>
                  ))}
                </div>
              </GlassPanel>
              <GlassPanel title="Sender">
                <Bar className="h-4 w-48 max-w-full" />
                <Bar className="h-12 w-full rounded-2xl" />
              </GlassPanel>
            </>
          }
        >
          <div aria-busy className="glass-panel overflow-hidden">
            <div className="flex gap-6 border-b border-glass-border px-5 py-3">
              <Bar className="h-3 w-20" />
              <Bar className="hidden h-3 w-28 md:block" />
              <Bar className="h-3 w-14" />
            </div>
            <ul className="divide-y divide-glass-border">
              {[0, 1, 2, 3, 4].map((i) => (
                <li key={i} className="flex items-center gap-6 px-5 py-4">
                  <Bar className="h-4 w-40 max-w-full" />
                  <Bar className="hidden h-4 w-56 md:block" />
                  <Bar className="ml-auto h-6 w-16 rounded-md" />
                  <Bar className="h-4 w-20" />
                </li>
              ))}
            </ul>
          </div>
        </GlassColumns>
      </SectionFrame>
    </GlassPage>
  );
}
