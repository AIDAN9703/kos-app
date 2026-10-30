import Link from "next/link";
import {
  dayLabel,
  DotTitle,
  MoneyChip,
  MoneyList,
  MoneyNote,
  MoneyRow,
  MonthStep,
} from "@/features/money/components/MoneyRow";
import { EmptyLine, EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { AccessDenied } from "@/shared/lib/errors";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { formatBps } from "@/shared/money";
import { getCommissionsBoard } from "../commissions.data";
import type {
  BrokerCommissions,
  CommissionLine,
  CommissionsBoardVM,
  PayrollRow,
} from "../commissions.types";
import { monthName, monthWords } from "../domain/commission-words";
import { payrollReference } from "../domain/pay";
import { CommissionLineRow } from "./CommissionLineRow";
import { MarkCommissionsPaidButton } from "./MarkCommissionsPaidButton";

/**
 * Money > Commissions (PORTALS 9.9, 10.1 rows 34–35): the month's payroll
 * list for team brokers, then one panel per broker with each trip's line
 * (Estimate, Owed or Paid). Outside brokers are paid by Zelle with Mark
 * paid on their panel; team brokers with Mark {month} paid on the payroll
 * list: one gold button per row or panel, its next step. The Money page
 * mounts it under ?tab=commissions; ?month=YYYY-MM picks the payroll month.
 */

const TAB_HREF = "/admin/money?tab=commissions";
const monthHref = (month: string) => `${TAB_HREF}&month=${month}`;
const brokerHref = (brokerId: string) => `/admin/people/${brokerId}`;
const tripHref = (tripId: string) => `/admin/trips/${tripId}`;
const money = (cents: number) => formatCentsAsCurrency(cents);

/** Paid lines shown per broker; the rest are counted. */
const PAID_SHOWN = 8;

export async function CommissionsTab({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  let board: CommissionsBoardVM;
  try {
    board = await getCommissionsBoard({ month: searchParams.month });
  } catch (error) {
    if (error instanceof AccessDenied) throw error;
    console.error("[Money] Couldn't load commissions", error);
    return <MoneyNote retryHref={TAB_HREF}>Couldn&apos;t load commissions</MoneyNote>;
  }

  if (board.brokers.length === 0 && !board.payroll?.rows.length) {
    return (
      <EmptyState title="No commissions yet">
        When a broker brings a trip, their commission shows here.
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {board.payroll ? <PayrollPanel payroll={board.payroll} /> : null}
      {board.brokers.map((b) => (
        <BrokerPanel key={b.brokerId} broker={b} />
      ))}
    </div>
  );
}

/**
 * The month's payroll list: each team broker, what's on it, and Mark {month}
 * paid; the month steps sit on the title row, and a Total row closes a list
 * of more than one.
 */
function PayrollPanel({ payroll }: { payroll: NonNullable<CommissionsBoardVM["payroll"]> }) {
  const owing = payroll.rows.some((r) => r.payableIds.length > 0);
  return (
    <GlassPanel
      flush={payroll.rows.length > 0}
      title={<DotTitle tone={owing ? "warn" : "neutral"}>Payroll</DotTitle>}
      aside={
        <div className="flex items-center gap-2">
          <MonthStep
            href={monthHref(payroll.prevMonth)}
            label={`Payroll for ${monthWords(payroll.prevMonth)}`}
            dir="prev"
          />
          <span className="min-w-28 text-center text-sm font-semibold text-foreground">
            {monthWords(payroll.month)}
          </span>
          <MonthStep
            href={monthHref(payroll.nextMonth)}
            label={`Payroll for ${monthWords(payroll.nextMonth)}`}
            dir="next"
          />
        </div>
      }
    >
      {payroll.rows.length === 0 ? (
        <EmptyLine>Nothing on payroll for {monthName(payroll.month)}.</EmptyLine>
      ) : (
        <MoneyList>
          {payroll.rows.map((r) => (
            <PayrollLine key={r.brokerId} row={r} month={payroll.month} />
          ))}
          {payroll.rows.length > 1 ? (
            <MoneyRow title="Total" amountCents={payroll.totalCents} />
          ) : null}
        </MoneyList>
      )}
    </GlassPanel>
  );
}

function PayrollLine({ row, month }: { row: PayrollRow; month: string }) {
  const refs = row.lines.map((l) => l.tripRef);
  const payable = row.lines.filter((l) => row.payableIds.includes(l.id));
  const nextDay = row.lines
    .filter((l) => l.state !== "PAID" && !l.payable && l.payableOn)
    .map((l) => l.payableOn!)
    .sort()[0];
  return (
    <MoneyRow
      href={brokerHref(row.brokerId)}
      title={row.name}
      sub={[row.rateBps !== null ? formatBps(row.rateBps) : null, refs.join(", ")]
        .filter(Boolean)
        .join(" · ")}
      meta={
        row.laterCents > 0 ? (
          <MoneyChip tone="neutral">{money(row.laterCents)} not payable yet</MoneyChip>
        ) : null
      }
      amountCents={row.totalCents}
      action={
        row.payableIds.length > 0 ? (
          <MarkCommissionsPaidButton
            target={{
              brokerId: row.brokerId,
              brokerName: row.name,
              via: "PAYROLL",
              commissionIds: row.payableIds,
              amountCents: row.payableCents,
              tripRefs: payable.map((l) => l.tripRef),
              zelleContact: null,
              label: `Mark ${monthName(month)} paid`,
              defaultReference: payrollReference(month),
            }}
          />
        ) : row.paidOn ? (
          <MoneyChip tone="ok">Paid {dayLabel(row.paidOn)}</MoneyChip>
        ) : nextDay ? (
          <span>Payable {dayLabel(nextDay)}</span>
        ) : null
      }
    />
  );
}

/**
 * One broker: who, Mark paid on the title row for an outside broker with
 * something payable, then how they're paid and their totals, and a line per
 * trip, running to the panel's foot.
 */
function BrokerPanel({ broker }: { broker: BrokerCommissions }) {
  const unpaid = broker.lines.filter((l) => l.state !== "PAID");
  const paid = broker.lines.filter((l) => l.state === "PAID");
  const shownPaid = paid.slice(0, PAID_SHOWN);
  const owed = broker.totals.owedCents + broker.totals.estimateCents;
  const payable = broker.lines.filter((l) => broker.payableIds.includes(l.id));
  return (
    <GlassPanel
      flush
      title={
        <Link href={brokerHref(broker.brokerId)} className="hover:underline">
          {broker.name}
        </Link>
      }
      aside={
        !broker.isTeam && broker.payableIds.length > 0 ? (
          <MarkCommissionsPaidButton
            target={{
              brokerId: broker.brokerId,
              brokerName: broker.name,
              via: "ZELLE",
              commissionIds: broker.payableIds,
              amountCents: broker.totals.payableCents,
              tripRefs: payable.map((l) => l.tripRef),
              zelleContact: broker.zelleContact,
              label: "Mark paid",
              defaultReference: null,
            }}
          />
        ) : null
      }
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pb-4 text-sm text-muted-foreground">
        <span className="flex flex-wrap items-center gap-2">
          <MoneyChip tone={broker.isTeam ? "info" : "neutral"}>
            {broker.isTeam ? "Team" : "Outside"}
          </MoneyChip>
          {broker.rateBps !== null ? (
            <MoneyChip tone="neutral">{formatBps(broker.rateBps)}</MoneyChip>
          ) : (
            <MoneyChip tone="warn">No rate set</MoneyChip>
          )}
        </span>
        <span>
          Owed <span className="font-semibold tabular-nums text-foreground">{money(owed)}</span>
        </span>
        <span>
          Paid this year{" "}
          <span className="font-semibold tabular-nums text-foreground">
            {money(broker.totals.paidThisYearCents)}
          </span>
        </span>
        <span>{broker.isTeam ? "Through payroll" : "By Zelle"}</span>
      </div>
      <MoneyList>
        {[...unpaid, ...shownPaid].map((l) => (
          <TripLine key={l.id} line={l} brokerRateBps={broker.rateBps} />
        ))}
        {paid.length > shownPaid.length ? (
          <li className="px-5 py-3 text-[13px] text-muted-foreground">
            And {paid.length - shownPaid.length} more paid this year.
          </li>
        ) : null}
      </MoneyList>
    </GlassPanel>
  );
}

/** One trip: Estimate (not done yet), Owed (locked) or Paid, with when. */
function TripLine({ line, brokerRateBps }: { line: CommissionLine; brokerRateBps: number | null }) {
  return (
    <CommissionLineRow line={line} href={tripHref(line.tripId)} brokerRateBps={brokerRateBps} />
  );
}
