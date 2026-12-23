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
        sideLabel="The email"
        side={
          <GlassPanel flush>
            <div className="flex flex-col gap-3 border-b border-glass-border px-5 py-4">
              <div className="flex flex-col gap-2 py-0.5">
                <Bar className="h-4 w-48 max-w-full" />
                <Bar className="h-5 w-56 max-w-full" />
              </div>
              <Bar className="h-10 w-44" />
            </div>
            <div className="h-[620px] animate-pulse bg-glass-inset xl:h-[calc(100svh-var(--top-bar-h,73px)-20rem)] xl:min-h-[420px]" />
          </GlassPanel>
        }
      >
        {children}
      </GlassColumns>
    </GlassPage>
  );
}

/** A campaign: a draft's four steps, the page the team waits for most. */
export function CampaignSkeleton() {
  return (
    <EmailPageSkeleton>
      <GlassPanel>
        <div className="flex flex-col gap-6">
          {[1, 2, 4, 2].map((rows, i) => (
            <div
              key={i}
              className="flex flex-col gap-4 border-t border-border pt-6 first:border-t-0 first:pt-0"
            >
              <div className="flex items-center gap-3">
                <Bar className="size-7 shrink-0" />
                <Bar className="h-5 w-36" />
              </div>
              {Array.from({ length: rows }, (_, row) => (
                <Bar key={row} className="h-13 w-full rounded-card" />
              ))}
            </div>
          ))}
        </div>
      </GlassPanel>
    </EmailPageSkeleton>
  );
}

export function WelcomeSkeleton() {
  return (
    <EmailPageSkeleton>
      <GlassPanel>
        <Bar className="h-6 w-full" />
        <Bar className="h-5 w-52 max-w-full" />
      </GlassPanel>
      <GlassPanel>
        <Bar className="h-6 w-36" />
        {[0, 1, 2].map((i) => (
          <Bar key={i} className="h-13 w-full rounded-card" />
        ))}
      </GlassPanel>
    </EmailPageSkeleton>
  );
}
