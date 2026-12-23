import type { ReactNode } from "react";
import { GlassColumns, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** The Offers screens while they load, in each page's own shape so nothing jumps. */

/** A pulsing placeholder; `className` gives its size and shape. */
export function Bar({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-full bg-glass-inset", className)} />;
}

/** Rows of a table or a list: a name over a line, and something on the right. */
function Rows({ count }: { count: number }) {
  return (
    <ul className="divide-y divide-glass-border border-t border-glass-border">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex items-center justify-between gap-6 px-5 py-4">
          <div className="flex min-w-0 flex-col gap-2">
            <Bar className="h-4 w-36 max-w-full" />
            <Bar className="h-4 w-24" />
          </div>
          <Bar className="h-6 w-20" />
        </li>
      ))}
    </ul>
  );
}

/** The list. */
export function OffersTableSkeleton() {
  return (
    <GlassPanel flush>
      <Bar className="mx-5 my-3.5 h-4 w-24" />
      <Rows count={4} />
    </GlassPanel>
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

/** A panel of label-and-value lines. */
function Facts({ title, count }: { title: string; count: number }) {
  return (
    <GlassPanel title={title}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex justify-between gap-4">
          <Bar className="h-4 w-20" />
          <Bar className="h-4 w-28" />
        </div>
      ))}
    </GlassPanel>
  );
}

/** Create an offer, and edit one. */
export function OfferFormSkeleton() {
  return (
    <GlassPage>
      <TitleRow />
      <GlassColumns sideLabel="Summary" side={<Facts title="Summary" count={5} />}>
        {["Discount", "Details", "Eligibility and usage", "Active dates"].map((title) => (
          <GlassPanel key={title} title={title}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Bar className="h-11 w-full rounded-control" />
              <Bar className="h-11 w-full rounded-control" />
            </div>
          </GlassPanel>
        ))}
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
      <div className="flex flex-col gap-5">
        <GlassPanel flush>
          <div className="grid grid-cols-2 md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex flex-col gap-2.5 px-5 py-4">
                <Bar className="h-4 w-24 max-w-full" />
                <Bar className="h-7 w-20" />
                <Bar className="h-4 w-24 max-w-full" />
              </div>
            ))}
          </div>
        </GlassPanel>
        <GlassColumns sideFirst sideLabel="Terms" side={<Facts title="Terms" count={6} />}>
          <GlassPanel title="Redemptions" flush>
            <Rows count={4} />
          </GlassPanel>
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
