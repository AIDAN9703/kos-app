import type { ReactNode } from "react";
import { SegmentedNav } from "@/shared/admin/filters";
import { monthOf, teamToday } from "@/shared/domain/local-time";
import { periodWords, shiftPeriod, type PeriodPick } from "@/shared/domain/period";
import type { RegionId } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import { MonthStep } from "./MoneyRow";
import { RegionMenu } from "./RegionMenu";

/** More regions than this don't fit a row of pills: they go in a menu. */
const PILL_REGIONS = 4;

/**
 * Month · Year · All time, the period's words as the row's h2 with a step
 * either side, and the regions when there's more than one (Financials and
 * the dashboard). Links only: the URL is the state, and `href` builds it
 * for the page. `children` sit at the row's end (Financials' Export CSV).
 * `split` puts the steps on the left and the pickers on the right, wrapping
 * under them on a phone.
 */
export function PeriodControls({
  period,
  regionId,
  regions,
  href,
  page,
  split = false,
  children,
}: {
  period: PeriodPick;
  regionId: RegionId | null;
  regions: { id: RegionId; name: string }[];
  href: (period: PeriodPick, regionId?: RegionId | null) => string;
  /** The steps' names: "{page} for November 2026". */
  page: string;
  split?: boolean;
  children?: ReactNode;
}) {
  const thisMonth = monthOf(teamToday(new Date()));
  const month: PeriodPick = period.kind === "month" ? period : { kind: "month", month: thisMonth };
  const year: PeriodPick =
    period.kind === "year"
      ? period
      : {
          kind: "year",
          year: Number((period.kind === "month" ? period.month : thisMonth).slice(0, 4)),
        };
  const prev = shiftPeriod(period, -1);
  const next = shiftPeriod(period, 1);
  const here = href(period, regionId);

  const picker = (
    <SegmentedNav
      label="Period"
      activeHref={here}
      links={[
        { href: href(month, regionId), label: "Month" },
        { href: href(year, regionId), label: "Year" },
        { href: href({ kind: "all" }, regionId), label: "All time" },
      ]}
    />
  );
  const words = (
    <h2
      className={cn(
        "text-base font-semibold tracking-tight text-foreground",
        prev && next && "min-w-[9.5rem] text-center"
      )}
    >
      {periodWords(period)}
    </h2>
  );
  const steps =
    prev && next ? (
      <div className="flex items-center gap-2">
        <MonthStep
          href={href(prev, regionId)}
          label={`${page} for ${periodWords(prev)}`}
          dir="prev"
        />
        {words}
        <MonthStep
          href={href(next, regionId)}
          label={`${page} for ${periodWords(next)}`}
          dir="next"
        />
      </div>
    ) : null;
  const regionLinks = [
    { href: href(period), label: "All regions" },
    ...regions.map((r) => ({ href: href(period, r.id), label: r.name })),
  ];
  const regionNav =
    regions.length === 0 ? null : regions.length > PILL_REGIONS ? (
      <RegionMenu links={regionLinks} activeHref={here} />
    ) : (
      <SegmentedNav label="Region" activeHref={here} links={regionLinks} />
    );

  if (split) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        {steps ?? <div className="flex h-9 items-center">{words}</div>}
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {picker}
          {regionNav}
          {children}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      {picker}
      {steps}
      {regionNav}
      {children}
    </div>
  );
}
