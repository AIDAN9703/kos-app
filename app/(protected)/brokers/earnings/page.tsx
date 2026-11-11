import type { Metadata } from "next";
import { CommissionLineRow } from "@/features/commissions/components/CommissionLineRow";
import { getMyEarnings } from "@/features/commissions/commissions.data";
import { earningsRate } from "@/features/commissions/domain/broker-rates";
import { owedWords } from "@/features/commissions/domain/commission-words";
import { MoneyList } from "@/features/money/components/MoneyRow";
import { pageError } from "@/shared/lib/utils/page-errors";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassFigure, GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { formatCents } from "@/shared/money/cents";

export const metadata: Metadata = { title: "Earnings · Broker portal" };

const PATH = "/brokers/earnings";

/**
 * The broker's Earnings (PORTALS 5.1): owed to them, large, with paid this
 * year and their rate beside it (paid by Zelle, to where KOS has on file:
 * a super admin enters it on their page), laid out like the owner's
 * Earnings; then a row per trip: Estimate until the trip is done, Owed once
 * it's locked, with the day it's payable, then Paid. A team record, or an
 * admin's, earns nothing (no rate, its older lines only). Behind
 * commission:view-own; a login with no broker record gets one short message
 * instead.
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
  const rate = earningsRate(broker);
  const opens = new Set(earnings.opensTripIds);
  const owed = totals.owedCents + totals.estimateCents;
  const paidTrips = lines.filter((l) => l.state === "PAID").length;
  const owedLine = owedWords(totals);

  return (
    <GlassPage>
      <GlassHeader title="Earnings" />
      <div className="flex flex-col gap-5">
        <GlassPanel flush className="sm:flex-row">
          {/* The headline, as the owner's Next payout; no min widths, so the row shrinks, not overflows. */}
          <div className="flex min-w-0 flex-col justify-center gap-1 p-5 sm:flex-1 md:px-6">
            <p className="text-[13px] text-muted-foreground">Owed to you</p>
            <p className="text-4xl font-semibold tracking-tight text-foreground tabular-nums">
              {formatCents(owed)}
            </p>
            <p className="text-[13px] text-muted-foreground">{owedLine}</p>
          </div>
          <dl className="grid grid-cols-2 divide-x divide-glass-border border-t border-glass-border sm:border-t-0 sm:border-l">
            {/* The figures beside it, split by a hairline rather than boxed. */}
            <GlassFigure
              label="Paid this year"
              value={formatCents(totals.paidThisYearCents)}
              line={
                paidTrips === 0
                  ? "No trips paid yet"
                  : `${paidTrips} trip${paidTrips === 1 ? "" : "s"}`
              }
              className="md:min-w-48"
            />
            <GlassFigure
              label="Your rate"
              value={rate.value}
              // A long Zelle email breaks rather than run past a phone's half-width column.
              line={<span className="wrap-anywhere">{rate.line}</span>}
              className="md:min-w-48"
            />
          </dl>
        </GlassPanel>

        {lines.length === 0 ? (
          broker.notEarning ? (
            <EmptyState title="No commissions">
              Only brokers earn commission: the KOS team doesn&apos;t.
            </EmptyState>
          ) : (
            <EmptyState title="No commissions yet">
              When a trip for one of your clients is booked, what you earn on it shows here.
            </EmptyState>
          )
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
