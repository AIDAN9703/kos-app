import Link from "next/link";
import { format, parse } from "date-fns";
import { Download } from "lucide-react";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassColumns, GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import type { MoneyReport, ReportFigures } from "../money.types";
import { reportCsvHref, reportHref } from "./money-search-params";
import { dayLabel, MoneyList, MonthStep } from "./MoneyRow";
import { plural } from "@/shared/lib/utils/plural";
import { shiftMonth } from "@/shared/domain/local-time";
import { formatCents } from "@/shared/money/cents";

/** "2026-10" as "October 2026". */
const monthWords = (month: string) =>
  format(parse(`${month}-01`, "yyyy-MM-dd", new Date()), "MMMM yyyy");
const prevMonth = (month: string) => shiftMonth(month, -1);
const nextMonth = (month: string) => shiftMonth(month, 1);
/** Money out of the line, as the money card shows it: "−$27,150.00". */
const out = (cents: number) => (cents === 0 ? formatCents(0) : `−${formatCents(cents)}`);

/** One column of the summary: all trips, or owners' boats and the KOS fleet. */
interface Column {
  title: string;
  figures: ReportFigures;
}

/** One line of the summary, top to bottom: Guest pays down to KOS net. */
interface SummaryLine {
  label: string;
  cents: (f: ReportFigures) => number;
  show: (cents: number) => string;
  /** Shown even at $0: where the money starts and the two totals. */
  always?: boolean;
  /** KOS keeps and KOS net, in bold. */
  strong?: boolean;
}

const LINES: SummaryLine[] = [
  { label: "Guest pays", cents: (f) => f.guestPaysCents, show: formatCents, always: true },
  { label: "Owner share", cents: (f) => f.ownerShareCents, show: out },
  { label: "Captains and costs", cents: (f) => f.costsCents, show: out },
  { label: "Tax", cents: (f) => f.taxCents, show: out },
  {
    label: "KOS keeps",
    cents: (f) => f.kosKeepsCents,
    show: formatCents,
    always: true,
    strong: true,
  },
  { label: "Commissions", cents: (f) => f.commissionCents, show: out },
  { label: "Stripe fees", cents: (f) => f.stripeFeesCents, show: out },
  { label: "KOS net", cents: (f) => f.kosNetCents, show: formatCents, always: true, strong: true },
];

/**
 * The month's lines as one statement: Guest pays → Owner share → Captains
 * and costs → KOS keeps → Commissions → Stripe fees → KOS net. A column for
 * all trips, and one each for owners' boats and the KOS fleet when the month
 * has both (with only one, it'd repeat All trips). A line that's $0 in every
 * column is left out (no tax, no commissions this month). Three columns
 * don't fit a phone: there each column is its own short list, one under the
 * other.
 */
function Summary({ report }: { report: MoneyReport }) {
  const split = report.owners.trips > 0 && report.fleet.trips > 0;
  const columns: Column[] = [
    { title: "All trips", figures: report.total },
    ...(split
      ? [
          { title: "Owners' boats", figures: report.owners },
          { title: "KOS fleet", figures: report.fleet },
        ]
      : []),
  ];
  const estimated = columns.some((c) => c.figures.commissionEstimated);
  const lines = LINES.filter(
    (line) => line.always || columns.some((c) => line.cents(c.figures) !== 0)
  ).map((line) => ({
    ...line,
    label: line.label === "Commissions" && estimated ? "Commissions, partly estimated" : line.label,
  }));
  return (
    <GlassPanel
      flush
      title="Summary"
      aside={
        split ? null : (
          <span className="text-[13px] text-muted-foreground">
            {plural(report.total.trips, "trip")}
          </span>
        )
      }
    >
      {split ? (
        <div className="divide-y divide-glass-border border-t border-glass-border sm:hidden">
          {columns.map((c) => (
            <section key={c.title} aria-label={c.title} className="pt-3 pb-2">
              <h3 className="flex items-baseline justify-between gap-3 px-5 pb-1 text-[13px] font-semibold text-foreground">
                {c.title}
                <span className="font-normal text-muted-foreground">
                  {plural(c.figures.trips, "trip")}
                </span>
              </h3>
              <dl>
                {lines.map((line) => (
                  <div
                    key={line.label}
                    className={cn(
                      "flex items-baseline justify-between gap-3 px-5 py-1.5 text-sm",
                      line.strong && "font-semibold"
                    )}
                  >
                    <dt className={line.strong ? "text-foreground" : "text-muted-foreground"}>
                      {line.label}
                    </dt>
                    <dd className="text-foreground tabular-nums">
                      {line.show(line.cents(c.figures))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      ) : null}
      <div className={cn("overflow-x-auto border-t border-glass-border", split && "max-sm:hidden")}>
        {/* Fixed columns from sm, so each value sits beside its label and an empty last
            column takes the rest, instead of the values running to the panel's far edge. */}
        <table className="w-full text-sm tabular-nums sm:table-fixed">
          <colgroup>
            <col className="sm:w-64" />
            {columns.map((c) => (
              <col key={c.title} className="sm:w-40" />
            ))}
          </colgroup>
          {split ? (
            <thead>
              <tr className="border-b border-glass-border text-[13px] text-muted-foreground">
                <th scope="col" className="px-5 py-2.5 text-left font-medium">
                  <span className="sr-only">Line</span>
                </th>
                {columns.map((c) => (
                  <th
                    key={c.title}
                    scope="col"
                    className="px-5 py-2.5 text-right font-medium whitespace-nowrap"
                  >
                    {c.title}
                    <span className="block text-xs font-normal">
                      {plural(c.figures.trips, "trip")}
                    </span>
                  </th>
                ))}
                <th aria-hidden className="max-sm:hidden" />
              </tr>
            </thead>
          ) : null}
          <tbody className="divide-y divide-glass-border">
            {lines.map((line) => (
              <tr
                key={line.label}
                className={cn(
                  "transition-colors hover:bg-glass-inset",
                  line.strong && "font-semibold"
                )}
              >
                <th
                  scope="row"
                  className={cn(
                    "px-5 py-2.5 text-left max-sm:w-full",
                    line.strong ? "text-foreground" : "font-normal text-muted-foreground"
                  )}
                >
                  {line.label}
                </th>
                {columns.map((c) => (
                  <td
                    key={c.title}
                    className="px-5 py-2.5 text-right whitespace-nowrap text-foreground"
                  >
                    {line.show(line.cents(c.figures))}
                  </td>
                ))}
                <td aria-hidden className="max-sm:hidden" />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </GlassPanel>
  );
}

/** KOS keeps and KOS net, the same two columns in the trips list and By region. */
const FIGURE_COLUMNS = "grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_7rem_7rem]";

/** The column names, once over the rows (from md; on a phone each row says KOS net). */
function FigureHeader({ first }: { first: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "hidden gap-x-4 border-t border-glass-border px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid",
        FIGURE_COLUMNS
      )}
    >
      <span>{first}</span>
      <span className="text-right">KOS keeps</span>
      <span className="text-right">KOS net</span>
    </div>
  );
}

/** A row's two figures: KOS keeps, then KOS net (beside it from md, under it on a phone). */
function Figures({ figures }: { figures: ReportFigures }) {
  return (
    <>
      <span className="text-right text-sm tabular-nums">
        <span className="sr-only">KOS keeps </span>
        <span className="block font-semibold text-foreground">
          {formatCents(figures.kosKeepsCents)}
        </span>
        <span className="block text-xs text-muted-foreground md:hidden">
          KOS net {formatCents(figures.kosNetCents)}
        </span>
      </span>
      <span className="hidden text-right text-sm font-semibold tabular-nums text-foreground md:block">
        <span className="sr-only">KOS net </span>
        {formatCents(figures.kosNetCents)}
      </span>
    </>
  );
}

/**
 * Money > Report (PORTALS 9.9): a month picker, then the month's numbers for
 * the trips sailing in it (Summary), the trips themselves, and Export CSV for
 * the accountant. By region sits beside them when more than one region had
 * trips; a region with none isn't listed.
 */
export function ReportTab({ report }: { report: MoneyReport }) {
  const { month } = report;
  const regions = report.regions.filter((r) => r.figures.trips > 0);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MonthStep
            href={reportHref(prevMonth(month))}
            label={`Report for ${monthWords(prevMonth(month))}`}
            dir="prev"
          />
          <h2 className="min-w-[9.5rem] text-center text-base font-semibold tracking-tight text-foreground">
            {monthWords(month)}
          </h2>
          <MonthStep
            href={reportHref(nextMonth(month))}
            label={`Report for ${monthWords(nextMonth(month))}`}
            dir="next"
          />
        </div>
        <Button asChild variant="glass" size="pill">
          <a href={reportCsvHref(month)} download>
            <Download aria-hidden />
            Export CSV
          </a>
        </Button>
      </div>

      {report.trips.length === 0 ? (
        <EmptyState title={`No trips sail in ${monthWords(month)}`}>
          The report counts trips by the month they sail. Step to another month above.
        </EmptyState>
      ) : (
        <GlassColumns
          sideLabel="By region"
          side={
            regions.length > 1 ? (
              <GlassPanel flush title="By region">
                <FigureHeader first="Region" />
                <MoneyList>
                  {regions.map((r) => (
                    <li
                      key={r.regionId}
                      className={cn("grid items-center gap-x-4 px-5 py-3", FIGURE_COLUMNS)}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-foreground">
                          {r.name}
                        </span>
                        <span className="block text-[13px] text-muted-foreground">
                          {plural(r.figures.trips, "trip")}
                        </span>
                      </span>
                      <Figures figures={r.figures} />
                    </li>
                  ))}
                </MoneyList>
              </GlassPanel>
            ) : null
          }
        >
          <Summary report={report} />

          <GlassPanel flush title={`Trips sailing in ${monthWords(month).split(" ")[0]}`}>
            <FigureHeader first="Trip" />
            <MoneyList>
              {report.trips.map((t) => (
                <li
                  key={t.tripId}
                  className={cn(
                    "relative grid items-center gap-x-4 gap-y-0.5 px-5 py-3 transition-colors hover:bg-glass-inset",
                    FIGURE_COLUMNS
                  )}
                >
                  <div className="min-w-0">
                    <Link
                      href={`/admin/trips/${t.tripId}`}
                      className="block truncate text-sm font-semibold text-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                    >
                      {t.tripRef} · {t.guestName}
                    </Link>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {dayLabel(t.sailsOn)} · {t.boats || "No boat"}
                      {t.fleet ? " · KOS fleet" : ""}
                      {t.stage === "CANCELLED" ? " · cancelled" : ""}
                    </p>
                  </div>
                  <Figures figures={t} />
                </li>
              ))}
            </MoneyList>
          </GlassPanel>
        </GlassColumns>
      )}
    </>
  );
}
