import type { ReactNode } from "react";
import { Bar } from "@/features/offers/components/admin/skeletons";
import { GlassColumns, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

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

/** One section: its title, and what's in it. */
function SectionSkeleton({ children }: { children: ReactNode }) {
  return (
    <GlassPanel>
      <Bar className="my-0.5 h-4.5 w-24" />
      {children}
    </GlassPanel>
  );
}

/** One field: its label over its control, as tall as `control` says, and the hint under it. */
function FieldSkeleton({
  control = "h-11",
  hint = false,
  className,
}: {
  control?: string;
  hint?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Bar className="my-0.5 h-4 w-24" />
      <Bar className={cn("w-full rounded-control", control)} />
      {hint ? <Bar className="my-1 h-3 w-36 max-w-full" /> : null}
    </div>
  );
}

/** An email's content, as EmailFields lays it out. */
function ContentSkeleton() {
  return (
    <SectionSkeleton>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldSkeleton />
        <FieldSkeleton hint />
      </div>
      <FieldSkeleton />
      <FieldSkeleton control="h-48" hint />
      <FieldSkeleton control="h-14" />
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldSkeleton />
        <FieldSkeleton />
      </div>
    </SectionSkeleton>
  );
}

/** A campaign: a draft's sections, the page the team waits for most. */
export function CampaignSkeleton() {
  return (
    <EmailPageSkeleton>
      <SectionSkeleton>
        <div className="@container">
          <div className="grid gap-4 @md:grid-cols-2 @2xl:grid-cols-3">
            <FieldSkeleton hint className="@md:col-span-2 @2xl:col-span-1" />
            <FieldSkeleton hint />
            <FieldSkeleton hint />
          </div>
        </div>
      </SectionSkeleton>
      <ContentSkeleton />
      <SectionSkeleton>
        <Bar className="h-10 w-58 max-w-full" />
      </SectionSkeleton>
      <SectionSkeleton>
        <Bar className="my-0.5 h-4 w-36" />
      </SectionSkeleton>
    </EmailPageSkeleton>
  );
}

export function WelcomeSkeleton() {
  return (
    <EmailPageSkeleton>
      <SectionSkeleton>
        {[0, 1, 2].map((row) => (
          <Bar key={row} className="my-0.5 h-4 w-full" />
        ))}
      </SectionSkeleton>
      <SectionSkeleton>
        <FieldSkeleton hint />
      </SectionSkeleton>
      <ContentSkeleton />
    </EmailPageSkeleton>
  );
}
