import type { Metadata } from "next";
import { CommissionLineRow } from "@/features/commissions/components/CommissionLineRow";
import { getMyEarnings } from "@/features/commissions/commissions.data";
import { money, MoneyList } from "@/features/money/components/MoneyRow";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassFigure, GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { formatBps } from "@/shared/money";

export const metadata: Metadata = { title: "Earnings · Broker portal" };

const PATH = "/brokers/earnings";

/**
 * The broker's Earnings (PORTALS 5.1): owed to them, large, with paid this
 * year and their rate (and how they're paid: team brokers through payroll,
 * outside brokers by Zelle) beside it, laid out like the owner's Earnings;
 * then a row per trip: Estimate until the trip is done, Owed once it's
 * locked, with the day it's payable, then Paid. Behind commission:view-own;
 * a login with no broker record gets one short message instead.
 */
export default async function BrokerEarningsPage() {
  const earnings = await getMyEarnings().catch(pageError(PATH));

  if (!earnings) {
    return (
      <GlassPage>
        <GlassHeader title="Earnings" />
        <EmptyState title="Your login isn't set up as a broker yet" className="w-full max-w-md">
          This login has no broker record yet. Once KOS adds one with your rate, your trips and what
          you earn on them show here.
        </EmptyState>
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
      <div className="flex flex-col gap-5">
        <GlassPanel flush className="sm:flex-row">
          {/* The headline, as the owner's Next payout; no min widths, so the row shrinks, not overflows. */}
          <div className="flex min-w-0 flex-col justify-center gap-1 p-5 sm:flex-1 md:px-6">
            <p className="text-[13px] text-muted-foreground">Owed to you</p>
            <p className="text-4xl font-semibold tracking-tight text-foreground tabular-nums">
              {money(owed)}
            </p>
            <p className="text-[13px] text-muted-foreground">{owedLine}</p>
          </div>
          <dl className="grid grid-cols-2 divide-x divide-glass-border border-t border-glass-border sm:border-t-0 sm:border-l">
            {/* The figures beside it, split by a hairline rather than boxed. */}
            <GlassFigure
              label="Paid this year"
              value={money(totals.paidThisYearCents)}
              line={
                paidTrips === 0
                  ? "No trips paid yet"
                  : `${paidTrips} trip${paidTrips === 1 ? "" : "s"}`
              }
              className="md:min-w-48"
            />
            <GlassFigure
              label="Your rate"
              value={broker.rateBps !== null ? formatBps(broker.rateBps) : "Not set"}
              line={broker.paidVia === "PAYROLL" ? "Paid through payroll" : "Paid by Zelle"}
              className="md:min-w-48"
            />
          </dl>
        </GlassPanel>

        {lines.length === 0 ? (
          <EmptyState title="No commissions yet">
            Each trip you bring shows here with what you earn on it.
          </EmptyState>
        ) : (
          <GlassPanel flush title="Trips">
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
