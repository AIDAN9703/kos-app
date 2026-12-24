import type { ReactNode } from "react";
import { Bar } from "@/features/offers/components/admin/skeletons";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";

/** The marketing screens while they load, in each page's own shape so nothing jumps. */

/** The Marketing menu and the title stay put, and the title's buttons keep their place. */
function Frame({
  title,
  actions,
  children,
}: {
  title: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader title={title} actions={actions} />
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

export function CampaignsSkeleton() {
  return (
    <Frame
      title="Campaigns"
      actions={<Bar className="size-10 bg-glass-strong max-sm:size-11 sm:w-40" />}
    >
      <Bar className="h-10 w-80 max-w-full bg-glass-strong" />
      <GlassPanel flush>
        <Bar className="mx-5 my-3.5 h-4 w-24" />
        <Rows count={5} picture />
      </GlassPanel>
      <div className="grid gap-5 xl:grid-cols-2">
        {["Welcome email", "Sender details"].map((title) => (
          <GlassPanel key={title} title={title}>
            <Bar className="h-4 w-64 max-w-full" />
            <Bar className="h-9 w-20" />
          </GlassPanel>
        ))}
      </div>
    </Frame>
  );
}

export function CalendarSkeleton() {
  return (
    <Frame
      title="Calendar"
      actions={
        <>
          <Bar className="h-10 w-26 bg-glass-strong" />
          <Bar className="h-10 w-40 bg-glass-strong" />
        </>
      }
    >
      <GlassPanel flush>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pt-5 pb-4">
          <Bar className="h-10 w-72 max-w-full" />
          <Bar className="h-4 w-64 max-w-full md:w-96" />
        </div>
        <div className="flex gap-4 border-t border-glass-border px-5 py-3 max-md:hidden">
          <Bar className="my-1.5 h-4 w-11" />
          <Bar className="h-7 w-52 rounded-lg" />
        </div>
        <div className="h-8 border-t border-glass-border bg-glass-inset" />
        <div className="grid grid-cols-7">
          {Array.from({ length: 35 }, (_, i) => (
            <div
              key={i}
              className="min-h-14 border-t border-l border-glass-border p-2 max-md:grid max-md:justify-center md:min-h-30 nth-[7n+1]:border-l-0"
            >
              <Bar className="size-5" />
            </div>
          ))}
        </div>
      </GlassPanel>
    </Frame>
  );
}

/** New campaign. */
export function NewCampaignSkeleton() {
  return (
    <GlassPage>
      <GlassHeader back="/admin/marketing/campaigns" title="New campaign" />
      <div aria-busy className="flex flex-col gap-5">
        <GlassPanel title="Templates">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <Bar key={i} className="h-22 w-full rounded-card" />
            ))}
          </div>
        </GlassPanel>
        <GlassPanel title="Duplicate a past campaign" flush>
          <Rows count={3} picture />
        </GlassPanel>
      </div>
    </GlassPage>
  );
}
