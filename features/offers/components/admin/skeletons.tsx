import type { ReactNode } from "react";
import { FormBar } from "@/shared/admin/components/FormBar";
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

/** A form's row: two fields, each a label over a box, and a line under the one with a hint. */
function FieldsSkeleton({ hint }: { hint?: "left" | "right" }) {
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      {(["left", "right"] as const).map((side) => (
        <div key={side} className="flex flex-col gap-1.5">
          <Bar className="h-5 w-24" />
          <Bar className="h-11 w-full rounded-control" />
          {hint === side ? <Bar className="h-5 w-40 max-w-full" /> : null}
        </div>
      ))}
    </div>
  );
}

/** The Summary: the code, the discount, and a line for each term. */
function SummarySkeleton() {
  return (
    <GlassPanel title="Summary">
      <div className="flex flex-col gap-1">
        <Bar className="h-8 w-48 max-w-full" />
        <Bar className="h-6 w-36" />
      </div>
      <div className="flex flex-col gap-2">
        {[0, 1, 2, 3].map((i) => (
          <Bar key={i} className="h-5 w-52 max-w-full" />
        ))}
      </div>
    </GlassPanel>
  );
}

/** Create an offer, and edit one. */
export function OfferFormSkeleton() {
  return (
    <GlassPage>
      <TitleRow />
      <GlassColumns sideLabel="Summary" side={<SummarySkeleton />}>
        <GlassPanel title="Offer details">
          <FieldsSkeleton />
          <FieldsSkeleton hint="left" />
        </GlassPanel>
        <GlassPanel title="Availability">
          <FieldsSkeleton />
          <FieldsSkeleton hint="right" />
          <div className="flex items-start justify-between gap-5 border-t border-border pt-4">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Bar className="h-5 w-32" />
              <Bar className="h-5 w-64 max-w-full" />
            </div>
            <Bar className="h-5 w-9" />
          </div>
        </GlassPanel>
      </GlassColumns>
      <FormBar status={<Bar className="h-5 w-52 max-w-full" />}>
        <Bar className="h-10 w-21 bg-glass-strong" />
        <Bar className="h-10 w-30 bg-glass-strong" />
      </FormBar>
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
        <GlassPanel title="Share">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
            <Bar className="size-28 shrink-0 rounded-control" />
            <Bar className="h-5 w-56 max-w-full" />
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
