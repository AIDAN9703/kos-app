import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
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
import { GlassColumns, GlassPanel } from "@/shared/admin/components/glass";
import { AccessDenied } from "@/shared/lib/errors";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { formatBps } from "@/shared/money";
import { getBrokerRates, getCommissionsBoard } from "../commissions.data";
import type {
  BrokerCommissions,
  CommissionLine,
  CommissionsBoardVM,
  PayrollRow,
} from "../commissions.types";
import { monthName, monthWords } from "../domain/commission-words";
import { payrollReference } from "../domain/pay";
import { BrokerRatesPanel } from "./BrokerRatesPanel";
import { CommissionLineRow } from "./CommissionLineRow";
import { MarkCommissionsPaidButton } from "./MarkCommissionsPaidButton";

/**
 * Money > Commissions (PORTALS 9.9, 10.1 rows 34–35): one panel per broker
 * with each trip's line (Estimate, Owed or Paid). Brokers are paid by Zelle,
 * with Mark paid on their panel: one gold button per panel, its next step,
 * for a super admin (`canPay`); anyone else reads what's payable. Team
 * records earn nothing now, so the month's payroll list shows only their
 * older commissions, paid through payroll. Beside them (after them on a
 * phone), Broker rates: each broker's usual rate, read-only, each opening
 * their page, where it's set (#broker-rates). The Money
 * page mounts it under ?tab=commissions; ?month=YYYY-MM picks the payroll
 * month.
 */

const TAB_HREF = "/admin/money?tab=commissions";
const monthHref = (month: string) => `${TAB_HREF}&month=${month}`;
const brokerHref = (brokerId: string) => `/admin/people/${brokerId}`;
const tripHref = (tripId: string) => `/admin/trips/${tripId}`;
const money = (cents: number) => formatCentsAsCurrency(cents);

/** Paid lines shown per broker; the rest are counted. */
const PAID_SHOWN = 8;

/**
 * One block's data, or null when it failed: it shows Retry and the other
 * block still loads. Access errors and Next's redirects aren't caught.
 */
async function settle<T>(work: Promise<T>, what: string): Promise<T | null> {
  try {
    return await work;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AccessDenied) throw error;
    console.error(`[Money] Couldn't load ${what}`, error);
    return null;
  }
}

export async function CommissionsTab({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const [board, rates] = await Promise.all([
    settle(getCommissionsBoard({ month: searchParams.month }), "commissions"),
    settle(getBrokerRates(), "broker rates"),
  ]);

  return (
    <GlassColumns
      sideLabel="Broker rates"
      side={
        <div id="broker-rates" className="flex scroll-mt-4 flex-col">
          {rates ? (
            <BrokerRatesPanel rates={rates} />
          ) : (
            <MoneyNote retryHref={TAB_HREF}>Couldn&apos;t load broker rates</MoneyNote>
          )}
        </div>
      }
    >
      {!board ? (
        <MoneyNote retryHref={TAB_HREF}>Couldn&apos;t load commissions</MoneyNote>
      ) : board.brokers.length === 0 && !board.payroll?.rows.length ? (
        <EmptyState title="No commissions yet">
          When a trip assigned to a broker is booked, their commission shows here.
        </EmptyState>
      ) : (
        <>
          {board.payroll ? <PayrollPanel payroll={board.payroll} canPay={board.canPay} /> : null}
          {board.brokers.map((b) => (
            <BrokerPanel key={b.brokerId} broker={b} canPay={board.canPay} />
          ))}
        </>
      )}
    </GlassColumns>
  );
}

/**
 * The month's payroll list: each team broker, what's on it, and Mark {month}
 * paid; the month steps sit on the title row, and a Total row closes a list
 * of more than one.
 */
function PayrollPanel({
  payroll,
  canPay,
}: {
  payroll: NonNullable<CommissionsBoardVM["payroll"]>;
  canPay: boolean;
}) {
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
            <PayrollLine key={r.brokerId} row={r} month={payroll.month} canPay={canPay} />
          ))}
          {payroll.rows.length > 1 ? (
            <MoneyRow title="Total" amountCents={payroll.totalCents} />
          ) : null}
        </MoneyList>
      )}
    </GlassPanel>
  );
}

function PayrollLine({ row, month, canPay }: { row: PayrollRow; month: string; canPay: boolean }) {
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
          canPay ? (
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
          ) : (
            <span>Payable now</span>
          )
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
function BrokerPanel({ broker, canPay }: { broker: BrokerCommissions; canPay: boolean }) {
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
        canPay && !broker.isTeam && broker.payableIds.length > 0 ? (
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
