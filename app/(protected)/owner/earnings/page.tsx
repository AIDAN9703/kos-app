import { redirect } from "next/navigation";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import { sumCents } from "@/shared/money";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { EarningsChart } from "@/features/owner-dashboard/components/EarningsChart";
import { StatementDownload } from "@/features/owner-dashboard/components/StatementDownload";
import { ToneChip } from "@/features/owner-dashboard/components/ToneChip";
import {
  buildMonthly,
  buildOwnerAnalytics,
  buildStatement,
  earningsByBoat,
  nextPayout,
} from "@/features/owner-dashboard/owner-analytics";
import { payoutAmount } from "@/features/owner-dashboard/owner-presentation";
import { charterPayoutWords } from "@/features/owner-dashboard/payout-words";
import {
  getMyBoats,
  getMyCharters,
  getMyOwnerView,
  requireOwnerPortal,
} from "@/features/owner-dashboard/owner.data";
import { statementMonthOptions } from "@/features/owner-dashboard/statement-months";
import { PayoutSetupCard } from "@/features/owner-payouts/components/PayoutSetupCard";
import { getMyPayoutSetup, getMyPayouts, syncMyDirectDeposit } from "@/features/owner-payouts/owner-payouts.data";

/**
 * Earnings (PORTALS 9.12), the Owner role only: how they're paid (at the top
 * until it's set up), the next payout, paid this year and booked ahead, the
 * months behind and ahead, each boat, and a statement by month where every
 * charter carries one payout word and its sentence (8.7).
 */
export default async function OwnerEarningsPage({ searchParams }: { searchParams: Promise<{ stripe?: string }> }) {
  await requireOwnerPortal();
  const [view, { stripe }] = await Promise.all([getMyOwnerView(), searchParams]);
  if (!view.canSeeMoney) redirect("/owner");
  const [boats, charters, setup, payouts] = await Promise.all([
    getMyBoats(),
    getMyCharters(),
    // Back from Stripe's setup pages: read where it stands (what we have if Stripe is down).
    // Never in "Open as owner": it's read-only.
    stripe === "return" && !view.viewOnly
      ? syncMyDirectDeposit().catch(() => getMyPayoutSetup())
      : getMyPayoutSetup(),
    getMyPayouts(),
  ]);
  const now = new Date();
  const year = now.getFullYear();
  const { kpis } = buildOwnerAnalytics(charters, boats, now);
  const next = nextPayout(charters, now);
  const byBoat = earningsByBoat(charters, boats, now);
  const months = buildStatement(charters);
  const how = { method: setup.payoutMethod, bankLast4: setup.stripeBankLast4 };
  const setUp =
    setup.payoutMethod === "ZELLE" ? Boolean(setup.zelleContact) : setup.payoutMethod === "STRIPE" && setup.stripeReady;
  const timezone = boats[0]?.timezone ?? "America/New_York";
  const thisMonth = formatBoatLocal(now, timezone, "yyyy-MM");
  const booked = charters.filter((c) => c.status !== "REQUEST");
  const statementMonths = statementMonthOptions({
    now,
    timezone,
    earliest: booked.length > 0 ? new Date(Math.min(...booked.map((c) => c.startsAt.getTime()))) : null,
  });
  const setupCard = <PayoutSetupCard setup={setup} linkExpired={stripe === "refresh"} />;

  return (
    <GlassPage>
      <GlassHeader title="Earnings" />
      <div className="flex flex-col gap-4">
        {setUp ? null : setupCard}

        <GlassPanel>
          <p className="text-sm text-muted-foreground">Next payout</p>
          <p className="flex flex-wrap items-baseline gap-x-2 text-foreground">
            <span className="text-4xl font-semibold tracking-tight tabular-nums">
              {next ? formatCentsAsWholeDollars(next.amountCents) : "—"}
            </span>
            {next ? (
              <span className="text-base font-medium text-muted-foreground">
                · {formatBoatLocal(next.on, next.timezone, "EEE MMM d")}
              </span>
            ) : null}
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:max-w-md sm:grid-cols-2">
            <Chip label={`Paid in ${year}`} value={formatCentsAsWholeDollars(kpis.paidThisYearCents)} />
            <Chip label="Booked ahead" value={formatCentsAsWholeDollars(kpis.bookedAheadCents)} />
          </div>
        </GlassPanel>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <EarningsChart monthly={buildMonthly(charters, now, 11, 3)} title="By month" className="xl:col-span-8" />
          <GlassPanel title="By boat" className="xl:col-span-4">
            {byBoat.length === 0 ? (
              <p className="text-sm text-muted-foreground">No earnings yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="pb-2 font-medium">Boat</th>
                    <th className="pb-2 text-right font-medium">Paid in {year}</th>
                    <th className="pb-2 text-right font-medium">Booked ahead</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-glass-border">
                  {byBoat.map((b) => (
                    <tr key={b.boatId}>
                      <td className="py-2.5">
                        <span className="block font-medium text-foreground">{b.boatName}</span>
                        {b.model ? <span className="block text-xs text-muted-foreground">{b.model}</span> : null}
                      </td>
                      <td className="py-2.5 text-right font-semibold text-foreground tabular-nums">
                        {formatCentsAsWholeDollars(b.paidThisYearCents)}
                      </td>
                      <td className="py-2.5 text-right text-foreground tabular-nums">
                        {formatCentsAsWholeDollars(b.bookedAheadCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </GlassPanel>
        </div>

        <GlassPanel title="Statement">
          {months.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No charters yet. Your first earnings will show here.</p>
          ) : (
            <div className="flex flex-col gap-5">
              {months.map((month) => {
                const paid = sumCents(month.rows.map((c) => c.paidOutCents));
                const ahead = sumCents(month.rows.filter((c) => c.payState === "BOOKED").map((c) => c.payoutCents ?? 0));
                const sameYear = month.key.startsWith(String(year));
                return (
                  <section key={month.key} aria-label={month.label}>
                    <header className="flex items-baseline justify-between gap-3 border-b border-glass-border pb-2">
                      <h3 className="text-sm font-semibold text-foreground">
                        {sameYear ? month.label.split(" ")[0] : month.label}
                      </h3>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {[
                          paid > 0 ? `${formatCentsAsWholeDollars(paid)} paid` : null,
                          ahead > 0 || month.key >= thisMonth ? `${formatCentsAsWholeDollars(ahead)} ahead` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || formatCentsAsWholeDollars(month.totalCents)}
                      </span>
                    </header>
                    <ul className="divide-y divide-glass-border">
                      {month.rows.map((c) => {
                        const words = charterPayoutWords(c, how, payouts.history, now);
                        return (
                          <li key={c.id} className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:gap-4">
                            <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                              <p className="min-w-0 truncate text-sm text-foreground">
                                <span className="font-medium">
                                  {formatBoatLocal(c.startsAt, c.timezone, "MMM d")} · {c.boatName}
                                </span>
                                <span className="text-muted-foreground tabular-nums"> · {c.tripRef}</span>
                              </p>
                              <span className="shrink-0 font-semibold text-foreground tabular-nums">
                                {payoutAmount(c) ?? "—"}
                              </span>
                            </div>
                            {words ? (
                              <div className="flex flex-col items-start gap-1 sm:w-72 sm:shrink-0">
                                <ToneChip tone={words.tone}>{words.chip}</ToneChip>
                                <p className="text-xs text-muted-foreground">{words.sentence}</p>
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </GlassPanel>

        <StatementDownload months={statementMonths} />

        {setUp ? setupCard : null}
      </div>
    </GlassPage>
  );
}

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl border border-glass-border bg-glass-inset px-4 py-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-semibold text-foreground tabular-nums">{value}</span>
    </div>
  );
}
