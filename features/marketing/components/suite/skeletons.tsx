import type { ReactNode } from "react";
import { Bar } from "@/features/offers/components/admin/skeletons";
import { GlassColumns, GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";

/** The marketing screens while they load, in each page's own shape so nothing jumps. */

/** The Marketing menu and the title stay put; `action` keeps the New button's place. */
function Frame({
  title,
  action = false,
  children,
}: {
  title: string;
  action?: boolean;
  children: ReactNode;
}) {
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader
          title={title}
          actions={
            action ? <Bar className="size-10 bg-glass-strong max-sm:size-11 sm:w-40" /> : null
          }
        />
        <div aria-busy className="flex flex-col gap-5">
          {children}
        </div>
      </SectionFrame>
    </GlassPage>
  );
}

/** A list's rows: a name over a line, and something on the right. */
function Rows({ count, picture = false }: { count: number; picture?: boolean }) {
  return (
    <ul className="divide-y divide-glass-border border-t border-glass-border">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex items-center gap-4 px-5 py-3.5">
          {picture ? <Bar className="h-10 w-15 shrink-0 rounded-lg max-sm:hidden" /> : null}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Bar className="h-4 w-44 max-w-full" />
            <Bar className="h-4 w-28 max-w-full" />
          </div>
          <Bar className="h-6 w-20" />
        </li>
      ))}
    </ul>
  );
}

export function OverviewSkeleton() {
  return (
    <Frame title="Overview" action>
      <GlassPanel title="Next out">
        <Bar className="h-7 w-56 max-w-full" />
        <Bar className="h-5 w-72 max-w-full" />
      </GlassPanel>
      <GlassPanel flush>
        <div className="grid grid-cols-2 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-2.5 px-5 py-4">
              <Bar className="h-4 w-28 max-w-full" />
              <Bar className="h-7 w-20" />
              <Bar className="h-4 w-24 max-w-full" />
            </div>
          ))}
        </div>
      </GlassPanel>
      <GlassPanel title="Last campaigns" flush>
        <Rows count={4} />
      </GlassPanel>
    </Frame>
  );
}

export function CampaignsSkeleton() {
  return (
    <Frame title="Campaigns" action>
      <GlassPanel flush>
        <Bar className="mx-5 my-3.5 h-4 w-24" />
        <Rows count={5} picture />
      </GlassPanel>
    </Frame>
  );
}

export function CalendarSkeleton() {
  return (
    <Frame title="Calendar">
      <GlassColumns
        side={
          <GlassPanel>
            <Bar className="h-5 w-36" />
            <Bar className="h-10 w-44 max-w-full" />
            <Bar className="h-4 w-48 max-w-full" />
          </GlassPanel>
        }
      >
        <GlassPanel>
          <div className="flex h-9 items-center justify-between max-sm:h-11">
            <Bar className="h-5 w-36" />
            <Bar className="h-9 w-20" />
          </div>
          <div className="grid grid-cols-7 overflow-hidden rounded-xl border border-glass-border max-sm:-mx-3">
            {Array.from({ length: 35 }, (_, i) => (
              <div
                key={i}
                className="min-h-13 border-r border-b border-glass-border p-1.5 nth-[7n]:border-r-0 nth-[n+29]:border-b-0 md:min-h-28"
              >
                <Bar className="size-6" />
              </div>
            ))}
          </div>
        </GlassPanel>
      </GlassColumns>
    </Frame>
  );
}

/** What do you want to send? */
export function NewCampaignSkeleton() {
  return (
    <GlassPage>
      <GlassHeader back="/admin/marketing/campaigns" title="What do you want to send?" />
      <div aria-busy className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Bar key={i} className="h-28 w-full rounded-card" />
        ))}
      </div>
    </GlassPage>
  );
}
