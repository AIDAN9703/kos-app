import type { ReactNode } from "react";
import { Bar } from "@/features/offers/components/admin/skeletons";
import { GlassColumns, GlassPage, GlassPanel } from "@/shared/admin/components/glass";

/** One campaign and the welcome email while they load, in the pages' own shape so nothing jumps. */

/** The title row and the email on the right, as every one of these pages has. */
function EmailPageSkeleton({ children }: { children: ReactNode }) {
  return (
    <GlassPage>
      <div aria-busy className="mb-5 flex min-h-10 flex-wrap items-center gap-4">
        <Bar className="size-10 shrink-0 bg-glass-strong" />
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-2">
          <Bar className="h-7 w-56 max-w-full bg-glass-strong" />
          <Bar className="h-6 w-40 max-w-full" />
        </div>
        <Bar className="h-10 w-36 bg-glass-strong max-sm:h-11" />
      </div>
      <GlassColumns
        split="7/5"
        sideLabel="Email preview"
        side={
          <GlassPanel flush>
            <div className="flex flex-col gap-4 border-b border-glass-border p-5 pb-4">
              <div className="flex items-center justify-between gap-3">
                <Bar className="h-5 w-20" />
                <Bar className="h-9 w-40" />
              </div>
              <div className="flex flex-col gap-2.5">
                <Bar className="h-4 w-64 max-w-full" />
                <Bar className="h-4 w-56 max-w-full" />
                <Bar className="h-4 w-60 max-w-full" />
              </div>
            </div>
            <div className="h-[560px] animate-pulse bg-glass-inset" />
          </GlassPanel>
        }
      >
        {children}
      </GlassColumns>
    </GlassPage>
  );
}

/** One section: its title, and a field each. */
function SectionSkeleton({ title = true, fields }: { title?: boolean; fields: number }) {
  return (
    <GlassPanel>
      {title ? (
        <div className="flex items-center justify-between gap-3">
          <Bar className="h-5 w-24" />
          <Bar className="h-4 w-20" />
        </div>
      ) : null}
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <Bar className="h-5 w-28" />
          <Bar className="h-11 w-full rounded-control" />
        </div>
      ))}
    </GlassPanel>
  );
}

/** A campaign: a draft's name and sections, the page the team waits for most. */
export function CampaignSkeleton() {
  return (
    <EmailPageSkeleton>
      <SectionSkeleton title={false} fields={1} />
      <SectionSkeleton fields={1} />
      <SectionSkeleton fields={1} />
      <SectionSkeleton fields={4} />
    </EmailPageSkeleton>
  );
}

export function WelcomeSkeleton() {
  return (
    <EmailPageSkeleton>
      <SectionSkeleton fields={2} />
      <SectionSkeleton fields={1} />
    </EmailPageSkeleton>
  );
}
