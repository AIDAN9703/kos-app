import Link from "next/link";
import { format, parse } from "date-fns";
import { CalendarX, Download } from "lucide-react";
import { AdminEmptyState } from "@/shared/admin/components/AdminEmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { shiftMonth } from "../domain/money-report";
import type { MoneyReport, ReportFigures } from "../money.types";
import { reportCsvHref, reportHref } from "./money-search-params";
import { dayLabel, money, MoneyList, MonthStep } from "./MoneyRow";

/** "2026-10" as "October 2026". */
const monthWords = (month: string) =>
  format(parse(`${month}-01`, "yyyy-MM-dd", new Date()), "MMMM yyyy");
const prevMonth = (month: string) => shiftMonth(month, -1);
const nextMonth = (month: string) => shiftMonth(month, 1);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Money out of the line, as the money card shows it: "−$27,150.00". */
const out = (cents: number) => (cents === 0 ? money(0) : `−${money(cents)}`);

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-3 py-1.5 text-sm",
        strong && "border-t border-glass-border pt-2.5 font-semibold text-foreground"
      )}
    >
      <dt className={strong ? undefined : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** One column: Guest pays → Owner share → Captains and costs → KOS keeps → Commissions → Stripe fees → KOS net. */
function Statement({ title, figures }: { title: string; figures: ReportFigures }) {
  return (
    <GlassPanel
      className="gap-2"
      title={title}
      aside={
        <span className="text-[13px] text-muted-foreground">{plural(figures.trips, "trip")}</span>
      }
    >
      <dl className="flex flex-col">
        <Line label="Guest pays" value={money(figures.guestPaysCents)} />
        <Line label="Owner share" value={out(figures.ownerShareCents)} />
        <Line label="Captains and costs" value={out(figures.costsCents)} />
        {figures.taxCents !== 0 ? <Line label="Tax" value={out(figures.taxCents)} /> : null}
        <Line label="KOS keeps" value={money(figures.kosKeepsCents)} strong />
        <Line
          label={figures.commissionEstimated ? "Commissions, partly estimated" : "Commissions"}
          value={out(figures.commissionCents)}
        />
        <Line label="Stripe fees" value={out(figures.stripeFeesCents)} />
        <Line label="KOS net" value={money(figures.kosNetCents)} strong />
      </dl>
    </GlassPanel>
  );
}

/**
 * Money > Report (PORTALS 9.9): a month picker, then the month's lines for
 * the trips sailing in it, for all trips and in two columns, owners' boats
 * and the KOS fleet (by region too when more than one is active). Then the
 * trips themselves, and Export CSV for the accountant. On a phone the
 * columns stack.
 */
export function ReportTab({ report }: { report: MoneyReport }) {
  const { month } = report;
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
        <Button asChild variant="glass" className="border-0 px-4 font-semibold">
          <a href={reportCsvHref(month)} download>
            <Download aria-hidden />
            Export CSV
          </a>
        </Button>
      </div>

      {report.trips.length === 0 ? (
        <AdminEmptyState
          icon={CalendarX}
          title={`No trips sail in ${monthWords(month)}`}
          description="The report counts trips by the month they sail. Step to another month above."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
            <Statement title="All trips" figures={report.total} />
            <Statement title="Owners' boats" figures={report.owners} />
            <Statement title="KOS fleet" figures={report.fleet} />
          </div>

          {report.regions.length > 0 ? (
            <GlassPanel className="gap-4" title="By region">
              <MoneyList>
                {report.regions.map((r) => (
                  <li
                    key={r.regionId}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3 text-sm"
                  >
                    <span className="font-medium text-foreground">
                      {r.name}
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        · {plural(r.figures.trips, "trip")}
                      </span>
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      KOS keeps{" "}
                      <span className="font-semibold text-foreground">
                        {money(r.figures.kosKeepsCents)}
                      </span>{" "}
                      · KOS net{" "}
                      <span className="font-semibold text-foreground">
                        {money(r.figures.kosNetCents)}
                      </span>
                    </span>
                  </li>
                ))}
              </MoneyList>
            </GlassPanel>
          ) : null}

          <GlassPanel
            className="gap-4"
            title={`Trips sailing in ${monthWords(month).split(" ")[0]}`}
          >
            <MoneyList>
              {report.trips.map((t) => (
                <li
                  key={t.tripId}
                  className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 px-5 py-3 transition-colors hover:bg-glass-inset md:grid-cols-[minmax(0,1fr)_7rem_7rem]"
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
                  <div className="text-right text-sm tabular-nums">
                    <span className="block font-semibold text-foreground">
                      {money(t.kosKeepsCents)}
                    </span>
                    <span className="block text-xs text-muted-foreground md:hidden">
                      KOS net {money(t.kosNetCents)}
                    </span>
                    <span className="hidden text-xs text-muted-foreground md:block">KOS keeps</span>
                  </div>
                  <div className="hidden text-right text-sm tabular-nums md:block">
                    <span className="block font-semibold text-foreground">
                      {money(t.kosNetCents)}
                    </span>
                    <span className="block text-xs text-muted-foreground">KOS net</span>
                  </div>
                </li>
              ))}
            </MoneyList>
          </GlassPanel>
        </>
      )}
    </>
  );
}
