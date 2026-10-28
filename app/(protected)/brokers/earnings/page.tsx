import type { ReactNode } from "react";
import { CommissionLineRow } from "@/features/commissions/components/CommissionLineRow";
import { getMyEarnings } from "@/features/commissions/commissions.data";
import { money, MoneyNote } from "@/features/money/components/MoneyRow";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { formatBps } from "@/shared/money";

const PATH = "/brokers/earnings";

/** One figure: what it is, the number, and one line under it. */
function Figure({ label, value, line }: { label: string; value: ReactNode; line: ReactNode }) {
  return (
    <GlassPanel className="gap-1 p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground xl:text-3xl">{value}</p>
      <p className="text-[13px] text-muted-foreground">{line}</p>
    </GlassPanel>
  );
}

/**
 * The broker's Earnings (PORTALS 5.1): owed to them and paid this year, their
 * rate and how they're paid (team brokers through payroll, outside brokers
 * by Zelle), then a row per trip: Estimate until the trip is done, Owed once
 * it's locked, with the day it's payable, then Paid. Behind
 * commission:view-own; a login with no broker record has nothing here yet.
 */
export default async function BrokerEarningsPage() {
  const earnings = await getMyEarnings().catch(pageError(PATH));

  if (!earnings) {
    return (
      <GlassPage>
        <GlassHeader title="Earnings" />
        <MoneyNote>Your login isn&apos;t set up as a broker yet. Ask KOS to add your rate.</MoneyNote>
      </GlassPage>
    );
  }

  const { broker, totals, lines } = earnings;
  const opens = new Set(earnings.opensTripIds);
  const owed = totals.owedCents + totals.estimateCents;
  const paidTrips = lines.filter((l) => l.state === "PAID").length;
  const owedLine =
    [
      totals.owedCents > 0 ? `${money(totals.owedCents)} locked` : null,
      totals.estimateCents > 0 ? `${money(totals.estimateCents)} estimate` : null,
    ]
      .filter(Boolean)
      .join(" · ") || "Nothing owed right now";

  return (
    <GlassPage>
      <GlassHeader title="Earnings" />
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Figure label="Owed to you" value={money(owed)} line={owedLine} />
          <Figure
            label="Paid this year"
            value={money(totals.paidThisYearCents)}
            line={paidTrips === 0 ? "No trips paid yet" : `${paidTrips} trip${paidTrips === 1 ? "" : "s"}`}
          />
          <Figure
            label="Your rate"
            value={broker.rateBps !== null ? formatBps(broker.rateBps) : "Not set"}
            line={broker.paidVia === "PAYROLL" ? "Paid through payroll" : "Paid by Zelle"}
          />
        </div>

        {lines.length === 0 ? (
          <MoneyNote>No commissions yet.</MoneyNote>
        ) : (
          <GlassPanel className="gap-4 p-4 sm:p-6">
            <h2 className="px-1 text-base font-semibold tracking-tight text-foreground">Trips</h2>
            <ul className="flex flex-col gap-2">
              {lines.map((line) => (
                <CommissionLineRow
                  key={line.id}
                  line={line}
                  href={opens.has(line.tripId) ? `/brokers/trips/${line.tripId}` : undefined}
                  brokerRateBps={broker.rateBps}
                />
              ))}
            </ul>
          </GlassPanel>
        )}
      </div>
    </GlassPage>
  );
}
