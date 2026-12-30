import type { ReactNode } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { BOOKING_SOURCE_LABELS } from "@/features/trips/trip-presentation";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassColumns, GlassFigure, GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { periodPhrase, periodWords } from "@/shared/domain/period";
import { monthName } from "@/shared/domain/when-words";
import { cn } from "@/shared/lib/utils/general-utils";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents, ratioPercent, signedCents } from "@/shared/money/cents";
import { statementLines } from "../domain/financials";
import type {
  BreakdownRowVM,
  FinancialsVM,
  StatementColumn,
  StatementTripVM,
} from "../money.types";
import { BoatsPanel } from "./BoatsPanel";
import { CompanyEntriesPanel } from "./CompanyEntriesPanel";
import { CompanyPanel } from "./CompanyPanel";
import { financialsCsvHref, financialsHref, moneyTabHref } from "./money-href";
import { dayLabel, FigureRows, FiguresBehind, MoneyChip, PairRows } from "./MoneyRow";
import { PeriodControls } from "./PeriodControls";

/** Money going out of what the guest paid: "−$27,150.00". */
const out = (cents: number) => signedCents(-cents);

/**
 * Money > Financials (PORTALS 9.9): the trips sailing in a month, a year or
 * all time as one statement, then the company's take, the breakdown, the
 * month's other income and overhead, and the boats; beside them money in,
 * bookings by source, commissions by broker, and what's held right now. Every
 * number opens where it comes from when there's a page for it. No
 * comparisons and no charts: the by-month table is the trend.
 */
export function FinancialsTab({ data }: { data: FinancialsVM }) {
  const { all } = data.statement;
  const empty = all.trips + all.cancelledTrips === 0;
  return (
    <>
      <PeriodControls
        period={data.period}
        regionId={data.regionId}
        regions={data.regions}
        href={financialsHref}
        page="Financials"
      >
        <Button asChild variant="glass" size="pill" className="sm:ml-auto">
          <a href={financialsCsvHref(data.period, data.regionId)} download>
            <Download aria-hidden />
            Export CSV
          </a>
        </Button>
      </PeriodControls>
      <GlassColumns
        sideLabel="Money in and who brought it"
        side={
          <>
            <MoneyIn data={data} />
            <Sources data={data} />
            <Brokers data={data} />
            <RightNow data={data} />
            <OwedToOwners data={data} />
          </>
        }
      >
        {empty ? (
          <GlassPanel
            title={
              data.period.kind === "all"
                ? "No trips yet"
                : `No trips sail in ${periodWords(data.period)}`
            }
          >
            <FiguresBehind trips={data.behind} />
            <EmptyLine>
              Financials count trips by the day they sail. Step to another period above.
            </EmptyLine>
          </GlassPanel>
        ) : (
          <Statement data={data} />
        )}
        {data.company ? (
          <CompanyPanel company={data.company} kosNetCents={all.kosNetCents} />
        ) : null}
        {empty ? null : <Breakdown data={data} />}
        {data.company?.entries && data.period.kind === "month" ? (
          <CompanyEntriesPanel entries={data.company.entries} month={data.period.month} />
        ) : null}
        {data.boats?.length ? <BoatsPanel boats={data.boats} /> : null}
      </GlassColumns>
    </>
  );
}

/**
 * The period's trips as one statement, Guest pays down to KOS net: a column
 * for all trips, and one each for owners' boats and the KOS fleet when the
 * period has both. Three columns don't fit a phone: there each column is its
 * own short list, one under the other. Under it, what guests have paid and
 * still owe.
 */
function Statement({ data }: { data: FinancialsVM }) {
  const { all, owners, fleet } = data.statement;
  const columns: { title: string; figures: StatementColumn }[] = [
    { title: "All trips", figures: all },
    ...(owners && fleet
      ? [
          { title: "Owners' boats", figures: owners },
          { title: "KOS fleet", figures: fleet },
        ]
      : []),
  ];
  const split = columns.length > 1;
  const lines = statementLines(columns.map((c) => c.figures));
  const show = (line: (typeof lines)[number], i: number) =>
    line.out ? out(line.cents[i]) : formatCents(line.cents[i]);
  return (
    <GlassPanel
      flush
      title={periodPhrase("Trips sailing", data.period)}
      aside={
        split ? null : (
          <span className="text-[13px] text-muted-foreground">{plural(all.trips, "trip")}</span>
        )
      }
    >
      {data.behind > 0 ? (
        <div className="px-5 pb-4">
          <FiguresBehind trips={data.behind} />
        </div>
      ) : null}
      {split ? (
        <div className="divide-y divide-glass-border border-t border-glass-border sm:hidden">
          {columns.map((c, i) => (
            <section key={c.title} aria-label={c.title} className="pt-3 pb-2">
              <h3 className="px-5 pb-1 text-[13px] font-semibold text-foreground">
                {c.title} · {plural(c.figures.trips, "trip")}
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
                    <dd className="text-foreground tabular-nums">{show(line, i)}</dd>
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
              <col key={c.title} className="sm:w-48" />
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
                    {c.title} · {plural(c.figures.trips, "trip")}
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
                {columns.map((c, i) => (
                  <td
                    key={c.title}
                    className="px-5 py-2.5 text-right whitespace-nowrap text-foreground"
                  >
                    {show(line, i)}
                  </td>
                ))}
                <td aria-hidden className="max-sm:hidden" />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="grid grid-cols-2 divide-x divide-glass-border border-t border-glass-border">
        <GlassFigure label="Guests have paid" value={formatCents(all.paidCents)} />
        <GlassFigure
          label="Still to collect"
          value={
            <FigureLink href={moneyTabHref("collect")}>{formatCents(all.balanceCents)}</FigureLink>
          }
        />
      </dl>
    </GlassPanel>
  );
}

/**
 * KOS keeps and KOS net beside a trip, each under its column's name. A phone
 * keeps only KOS net, with no header, so the trip and guest have the width.
 */
const TRIP_COLUMNS = "grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_8rem_8rem]";

/** The breakdown, by the period's grain: a month's trips, a year's months, all time's years. */
function Breakdown({ data }: { data: FinancialsVM }) {
  const { breakdown } = data;
  if (breakdown.grain === "trip") return <ByTrip trips={breakdown.trips} />;
  return (
    <GlassPanel flush title={breakdown.grain === "month" ? "By month" : "By year"}>
      <div className="overflow-x-auto border-t border-glass-border">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-glass-border text-[13px] text-muted-foreground">
              <th scope="col" className="px-5 py-2.5 text-left font-medium">
                {breakdown.grain === "month" ? "Month" : "Year"}
              </th>
              {["Trips", "Guest pays", "Expenses", "KOS keeps", "KOS net"].map((name) => (
                <th
                  key={name}
                  scope="col"
                  className="px-5 py-2.5 text-right font-medium whitespace-nowrap"
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-glass-border">
            {breakdown.rows.map((row) => (
              <BreakdownRow key={periodWords(row.period)} row={row} regionId={data.regionId} />
            ))}
          </tbody>
        </table>
      </div>
    </GlassPanel>
  );
}

/** A month or a year: the whole row opens it. */
function BreakdownRow({
  row,
  regionId,
}: {
  row: BreakdownRowVM;
  regionId: FinancialsVM["regionId"];
}) {
  const cell = "px-5 py-2.5 text-right whitespace-nowrap text-foreground";
  return (
    <tr className="relative transition-colors hover:bg-glass-inset">
      <th scope="row" className="px-5 py-2.5 text-left font-semibold">
        <Link
          href={financialsHref(row.period, regionId)}
          className="text-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
        >
          {row.period.kind === "month" ? monthName(row.period.month) : periodWords(row.period)}
        </Link>
      </th>
      <td className={cell}>{row.trips}</td>
      <td className={cell}>{formatCents(row.guestPaysCents)}</td>
      <td className={cell}>{out(row.expensesCents)}</td>
      <td className={cell}>{formatCents(row.kosKeepsCents)}</td>
      <td className={cn(cell, "font-semibold")}>{formatCents(row.kosNetCents)}</td>
    </tr>
  );
}

/** The month's trips, by the day they sail: each row opens the trip. */
function ByTrip({ trips }: { trips: StatementTripVM[] }) {
  return (
    <GlassPanel flush title="By trip">
      <div
        aria-hidden
        className={cn(
          "grid gap-x-4 border-t border-glass-border px-5 py-2.5 text-[13px] font-medium text-muted-foreground max-md:hidden",
          TRIP_COLUMNS
        )}
      >
        <span>Trip</span>
        <span className="text-right">KOS keeps</span>
        <span className="text-right">KOS net</span>
      </div>
      <ul className="divide-y divide-glass-border border-t border-glass-border">
        {trips.map((t) => (
          <li
            key={t.tripId}
            className={cn(
              "relative grid items-center gap-x-4 px-5 py-3 transition-colors hover:bg-glass-inset",
              TRIP_COLUMNS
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
                {[
                  t.sailsOn ? dayLabel(t.sailsOn) : null,
                  t.boats || "No boat",
                  t.fleet ? "KOS fleet" : null,
                  t.cancelled ? "cancelled" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <span className="text-right text-sm tabular-nums text-foreground max-md:hidden">
              <span className="sr-only">KOS keeps </span>
              {formatCents(t.kosKeepsCents)}
            </span>
            <span className="text-right text-sm font-semibold tabular-nums text-foreground">
              <span className="sr-only">KOS net </span>
              {formatCents(t.kosNetCents)}
            </span>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}

/** A figure that opens where it comes from. */
function FigureLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="hover:underline">
      {children}
    </Link>
  );
}

/** Money that moved in the period, by the day it moved, all trips' stages. */
function MoneyIn({ data }: { data: FinancialsVM }) {
  const { cash, period } = data;
  return (
    <GlassPanel
      flush
      title={`Money in, ${period.kind === "all" ? "all time" : periodWords(period)}`}
    >
      <FigureRows
        rows={[
          { label: "Received from guests", value: formatCents(cash.receivedCents) },
          { label: "Refunded", value: out(cash.refundedCents) },
          { label: "Chargebacks lost", value: out(cash.lostDisputeCents) },
          { label: "Net received", value: formatCents(cash.netCents), strong: true },
        ]}
      />
    </GlassPanel>
  );
}

/**
 * Trips booked in the period by where they came from, most first. Not links:
 * Trips can't list by the day booked, so no list there matches a count.
 */
function Sources({ data }: { data: FinancialsVM }) {
  const { sources } = data;
  if (sources.total === 0) return null;
  return (
    <GlassPanel flush title={`${periodPhrase("Booked", data.period)} · ${sources.total}`}>
      <FigureRows
        rows={sources.rows.map((s) => ({
          label: BOOKING_SOURCE_LABELS[s.source],
          value: (
            <span className="flex gap-4">
              <span>{s.count}</span>
              <span className="w-12">{ratioPercent(s.share)}</span>
            </span>
          ),
        }))}
      />
    </GlassPanel>
  );
}

/** What each broker earned on the period's trips and was paid in it; each opens their page. */
function Brokers({ data }: { data: FinancialsVM }) {
  if (data.brokers.length === 0) return null;
  return (
    <GlassPanel
      flush
      title="Commissions by broker"
      aside={
        <Button asChild variant="glass" size="pill-sm">
          <Link href={moneyTabHref("commissions")}>Open Commissions</Link>
        </Button>
      }
    >
      <PairRows
        heads={["Broker", "Earned", "Paid"]}
        rows={data.brokers.map((b) => ({
          key: b.brokerId,
          name: b.name,
          href: `/admin/directory/${b.brokerId}`,
          chip: b.estimated ? <MoneyChip tone="neutral">Estimate</MoneyChip> : null,
          a: b.earnedCents,
          b: b.paidCents,
        }))}
      />
    </GlassPanel>
  );
}

/**
 * Guest money as it stands, whatever the period: what guests still owe, and
 * what KOS holds for trips that haven't ended less what already went to
 * their owners. The only place these figures are shown (the Dashboard's
 * Cash position came off 2026-12-27). Every region's, so not shown with a
 * region picked.
 */
function RightNow({ data }: { data: FinancialsVM }) {
  const { now } = data;
  if (!now) return null;
  return (
    <GlassPanel id="right-now" flush title="Right now">
      <FigureRows
        rows={[
          {
            label: "Guests owe",
            value: (
              <FigureLink href={moneyTabHref("collect")}>
                {formatCents(now.guestsOweCents)}
              </FigureLink>
            ),
          },
          { label: "Paid for trips still to sail", value: formatCents(now.heldCents) },
          ...(now.noBoatTrips > 0
            ? [
                {
                  label: `${plural(now.noBoatTrips, "trip")} with no boat`,
                  value: formatCents(now.noBoatCents),
                },
              ]
            : []),
          { label: "Already sent to owners for them", value: out(now.sentToOwnersCents) },
          { label: "Should be on hand", value: formatCents(now.onHandCents), strong: true },
        ]}
      />
    </GlassPanel>
  );
}

/** What each owner is owed now and for trips still to sail; each opens their page. Every region's. */
function OwedToOwners({ data }: { data: FinancialsVM }) {
  const owners = data.now?.owners ?? [];
  if (owners.length === 0) return null;
  return (
    <GlassPanel
      flush
      title="Owed to owners"
      aside={
        <Button asChild variant="glass" size="pill-sm">
          <Link href={moneyTabHref("pay")}>Open To pay</Link>
        </Button>
      }
    >
      <PairRows
        heads={["Owner", "Owed now", "Still to sail"]}
        rows={owners.map((o) => ({
          key: o.ownerAccountId,
          name: o.name,
          href: `/admin/directory/owners/${o.ownerAccountId}`,
          a: o.owedNowCents,
          b: o.toSailCents,
        }))}
      />
    </GlassPanel>
  );
}
