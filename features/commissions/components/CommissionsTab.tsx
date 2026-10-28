import Link from "next/link";
import { Percent } from "lucide-react";
import {
  dayLabel,
  DotTitle,
  MoneyChip,
  MoneyList,
  MoneyNote,
  MoneyRow,
  MonthStep,
} from "@/features/money/components/MoneyRow";
import { AdminEmptyState } from "@/shared/admin/components/AdminEmptyState";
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
 * list. The Money page mounts it under ?tab=commissions; ?month=YYYY-MM picks
 * the payroll month.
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
      <AdminEmptyState
        icon={Percent}
        title="No commissions yet"
        description="When a broker brings a trip, their commission shows here."
      />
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

/** The month's payroll list: each team broker, what's on it, and Mark {month} paid. */
function PayrollPanel({ payroll }: { payroll: NonNullable<CommissionsBoardVM["payroll"]> }) {
  const owing = payroll.rows.some((r) => r.payableIds.length > 0);
  return (
    <GlassPanel className="gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
          <DotTitle tone={owing ? "warn" : "neutral"}>
            Payroll · {monthWords(payroll.month)}
          </DotTitle>
        </h2>
        <div className="flex items-center gap-2">
          {payroll.rows.length > 0 ? (
            <span className="mr-1 text-sm text-muted-foreground">
              Total{" "}
              <span className="font-semibold tabular-nums text-foreground">
                {money(payroll.totalCents)}
              </span>
            </span>
          ) : null}
          <MonthStep
            href={monthHref(payroll.prevMonth)}
            label={`Payroll for ${monthWords(payroll.prevMonth)}`}
            dir="prev"
          />
          <MonthStep
            href={monthHref(payroll.nextMonth)}
            label={`Payroll for ${monthWords(payroll.nextMonth)}`}
            dir="next"
          />
        </div>
      </div>
      {payroll.rows.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">
          Nothing on payroll for {monthName(payroll.month)}.
        </p>
      ) : (
        <MoneyList>
          {payroll.rows.map((r) => (
            <PayrollLine key={r.brokerId} row={r} month={payroll.month} />
          ))}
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
          <MoneyChip tone="ok">Paid {dayLabel(row.paidOn, "MMM d")}</MoneyChip>
        ) : nextDay ? (
          <span>Payable {dayLabel(nextDay)}</span>
        ) : null
      }
    />
  );
}

/** One broker: who, how they're paid, what's owed, and a line per trip. */
function BrokerPanel({ broker }: { broker: BrokerCommissions }) {
  const unpaid = broker.lines.filter((l) => l.state !== "PAID");
  const paid = broker.lines.filter((l) => l.state === "PAID");
  const shownPaid = paid.slice(0, PAID_SHOWN);
  const owed = broker.totals.owedCents + broker.totals.estimateCents;
  const payable = broker.lines.filter((l) => broker.payableIds.includes(l.id));
  return (
    <GlassPanel className="gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
            <Link href={brokerHref(broker.brokerId)} className="hover:underline">
              {broker.name}
            </Link>
          </h2>
          <MoneyChip tone={broker.isTeam ? "info" : "neutral"}>
            {broker.isTeam ? "Team" : "Outside"}
          </MoneyChip>
          {broker.rateBps !== null ? (
            <MoneyChip tone="neutral">{formatBps(broker.rateBps)}</MoneyChip>
          ) : (
            <MoneyChip tone="warn">No rate set</MoneyChip>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          <span>
            Owed <span className="font-semibold tabular-nums text-foreground">{money(owed)}</span>
          </span>
          <span>
            Paid this year{" "}
            <span className="font-semibold tabular-nums text-foreground">
              {money(broker.totals.paidThisYearCents)}
            </span>
          </span>
          {broker.isTeam ? (
            <span>Through payroll</span>
          ) : broker.payableIds.length > 0 ? (
            <MarkCommissionsPaidButton
              className="max-sm:w-full"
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
          ) : null}
        </div>
      </div>
      <MoneyList>
        {[...unpaid, ...shownPaid].map((l) => (
          <TripLine key={l.id} line={l} brokerRateBps={broker.rateBps} />
        ))}
      </MoneyList>
      {paid.length > shownPaid.length ? (
        <p className="text-[13px] text-muted-foreground">
          And {paid.length - shownPaid.length} more paid this year.
        </p>
      ) : null}
    </GlassPanel>
  );
}

/** One trip: Estimate (not done yet), Owed (locked) or Paid, with when. */
function TripLine({ line, brokerRateBps }: { line: CommissionLine; brokerRateBps: number | null }) {
  return (
    <CommissionLineRow line={line} href={tripHref(line.tripId)} brokerRateBps={brokerRateBps} />
  );
}
