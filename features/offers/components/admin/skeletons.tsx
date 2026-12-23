import type { ReactNode } from "react";
import { GlassColumns, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** The Offers screens while they load, in each page's own shape so nothing jumps. */

/** A pulsing placeholder; `className` gives its size and shape. */
export function Bar({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-full bg-glass-inset", className)} />;
}

/** A ticket's shape: the stub, then the code, its days and its count. */
export function TicketSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("flex min-h-40 overflow-hidden rounded-panel bg-glass", className)}>
      <div className="w-26 shrink-0 animate-pulse bg-secondary sm:w-38" />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-5">
        <Bar className="h-6 w-32 max-w-full" />
        <Bar className="h-4 w-24 max-w-full" />
        <Bar className="h-4 w-28 max-w-full" />
        <Bar className="mt-auto h-4 w-20 max-w-full" />
      </div>
    </div>
  );
}

function TitleRow({ children }: { children?: ReactNode }) {
  return (
    <div aria-busy className="mb-5 flex min-h-10 flex-wrap items-center gap-4">
      <Bar className="size-10 shrink-0 bg-glass-strong" />
      <Bar className="h-7 w-48 max-w-full bg-glass-strong" />
      {children}
    </div>
  );
}

/** Make an offer, and change one. */
export function OfferFormSkeleton() {
  return (
    <GlassPage>
      <TitleRow />
      <GlassColumns split="7/5" sideFirst sideLabel="The offer so far" side={<TicketSkeleton />}>
        <GlassPanel>
          <div className="flex flex-col gap-6">
            {[4, 0, 3, 0].map((tiles, i) => (
              <div
                key={i}
                className="flex flex-col gap-3 border-t border-border pt-5 first:border-t-0 first:pt-0"
              >
                <Bar className="h-5 w-40" />
                {tiles === 0 ? (
                  <Bar className="h-11 w-full rounded-control" />
                ) : (
                  <div className={cn("grid grid-cols-2 gap-2.5", tiles === 4 && "sm:grid-cols-4")}>
                    {Array.from({ length: tiles }, (_, tile) => (
                      <Bar key={tile} className="h-20 w-full rounded-card" />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </GlassPanel>
      </GlassColumns>
    </GlassPage>
  );
}

/** One offer. */
export function OfferPageSkeleton() {
  return (
    <GlassPage>
      <TitleRow>
        <div className="flex gap-2 sm:ml-auto">
          <Bar className="h-10 w-28 bg-glass-strong" />
          <Bar className="h-10 w-28 bg-glass-strong" />
        </div>
      </TitleRow>
      <GlassColumns
        sideFirst
        sideLabel="About this offer"
        header={<TicketSkeleton />}
        side={
          <GlassPanel title="Details">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex justify-between gap-4 py-1">
                <Bar className="h-4 w-20" />
                <Bar className="h-4 w-24" />
              </div>
            ))}
          </GlassPanel>
        }
      >
        <GlassPanel flush>
          <ul className="divide-y divide-glass-border">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex items-center justify-between gap-6 px-5 py-4">
                <div className="flex min-w-0 flex-col gap-2">
                  <Bar className="h-4 w-36 max-w-full" />
                  <Bar className="h-4 w-24" />
                </div>
                <Bar className="h-4 w-20" />
              </li>
            ))}
          </ul>
        </GlassPanel>
      </GlassColumns>
    </GlassPage>
  );
}
