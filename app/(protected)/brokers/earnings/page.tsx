import { Percent, UserRound } from "lucide-react";
import { CommissionLineRow } from "@/features/commissions/components/CommissionLineRow";
import { getMyEarnings } from "@/features/commissions/commissions.data";
import { money, MoneyList } from "@/features/money/components/MoneyRow";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { AdminEmptyState } from "@/shared/admin/components/AdminEmptyState";
import { GlassFigure, GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { formatBps } from "@/shared/money";

const PATH = "/brokers/earnings";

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
      <GlassPage compact>
        <GlassHeader title="Earnings" />
        <AdminEmptyState
          icon={UserRound}
          title="Your login isn't set up as a broker yet"
          description="Ask KOS to add your rate. Your trips and what you earn on them show here after that."
        />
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
    <GlassPage compact>
      <GlassHeader title="Earnings" />
      <div className="flex flex-col gap-5">
        <GlassPanel className="gap-0 p-0">
          <dl className="grid grid-cols-1 divide-y divide-glass-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <GlassFigure label="Owed to you" value={money(owed)} line={owedLine} />
            <GlassFigure
              label="Paid this year"
              value={money(totals.paidThisYearCents)}
              line={
                paidTrips === 0
                  ? "No trips paid yet"
                  : `${paidTrips} trip${paidTrips === 1 ? "" : "s"}`
              }
            />
            <GlassFigure
              label="Your rate"
              value={broker.rateBps !== null ? formatBps(broker.rateBps) : "Not set"}
              line={broker.paidVia === "PAYROLL" ? "Paid through payroll" : "Paid by Zelle"}
            />
          </dl>
        </GlassPanel>

        {lines.length === 0 ? (
          <AdminEmptyState
            icon={Percent}
            title="No commissions yet"
            description="Each trip you bring shows here with what you earn on it."
          />
        ) : (
          <GlassPanel className="gap-4" title="Trips">
            <MoneyList>
              {lines.map((line) => (
                <CommissionLineRow
                  key={line.id}
                  line={line}
                  href={opens.has(line.tripId) ? `/brokers/trips/${line.tripId}` : undefined}
                  brokerRateBps={broker.rateBps}
                />
              ))}
            </MoneyList>
          </GlassPanel>
        )}
      </div>
    </GlassPage>
  );
}
