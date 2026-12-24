import { Bar } from "@/features/offers/components/admin/skeletons";
import type { IdeaKind } from "@/features/marketing/studio.validation";
import { GlassColumns, GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";

/** Ideas on their way, in their cards' shape. */
export function IdeaCardsSkeleton({ kind }: { kind: IdeaKind }) {
  return (
    <div aria-hidden className="flex flex-col gap-5">
      {[0, 1].map((i) => (
        <GlassPanel key={i}>
          <div className="@container">
            <div className="flex flex-col gap-4 @md:flex-row @md:gap-5">
              {kind === "POST" ? (
                <Bar className="aspect-[8/5] w-full shrink-0 self-start rounded-card @md:aspect-[4/5] @md:w-36" />
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <Bar className="h-5 w-56 max-w-full" />
                <Bar className="h-4 w-72 max-w-full" />
                <div className="mt-2 flex flex-col gap-2.5">
                  <Bar className="h-4 w-full" />
                  <Bar className="h-4 w-11/12" />
                  <Bar className="h-4 w-2/3" />
                </div>
              </div>
            </div>
          </div>
        </GlassPanel>
      ))}
    </div>
  );
}

/** A label over a box. */
function FieldSkeleton({ box = "h-11" }: { box?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Bar className="h-5 w-20" />
      <Bar className={`${box} w-full rounded-control`} />
    </div>
  );
}

/** The page while it loads. */
export function IdeaStudioSkeleton() {
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader title="Idea Studio" />
        <div aria-busy>
          <GlassColumns
            split="7/5"
            sideFirst
            side={
              <GlassPanel title="New ideas">
                <FieldSkeleton box="h-10" />
                <FieldSkeleton box="h-24" />
                <FieldSkeleton box="h-24" />
                <div className="grid grid-cols-2 gap-4">
                  {[0, 1, 2, 3].map((i) => (
                    <FieldSkeleton key={i} />
                  ))}
                </div>
                <Bar className="h-10 w-full bg-glass-strong" />
              </GlassPanel>
            }
          >
            <Bar className="h-9 w-56 max-w-full bg-glass-strong" />
            <IdeaCardsSkeleton kind="POST" />
          </GlassColumns>
        </div>
      </SectionFrame>
    </GlassPage>
  );
}
