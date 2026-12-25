import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import { sumCents } from "@/shared/money";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import {
  GlassColumns,
  GlassFigure,
  GlassHeader,
  GlassPage,
  GlassPanel,
} from "@/shared/admin/components/glass";
import { EarningsChart } from "@/features/owner-dashboard/components/EarningsChart";
import { StatementDownload } from "@/features/owner-dashboard/components/StatementDownload";
import { ToneChip } from "@/features/owner-dashboard/components/ToneChip";
import {
  afterNextPayoutCents,
  buildMonthly,
  buildOwnerAnalytics,
  buildStatement,
  earningsByBoat,
  nextPayout,
  stillToComeCents,
} from "@/features/owner-dashboard/owner-analytics";
import { ownerDay, payoutAmount } from "@/features/owner-dashboard/owner-presentation";
import { charterPayoutWords, payoutHow } from "@/features/owner-dashboard/payout-words";
import {
  getMyBoats,
  getMyCharters,
  getMyOwnerView,
  requireOwnerPortal,
} from "@/features/owner-dashboard/owner.data";
import { statementMonthOptions } from "@/features/owner-dashboard/statement-months";
import { PayoutSetupCard } from "@/features/owner-payouts/components/PayoutSetupCard";
import {
  getMyPayoutSetup,
  getMyPayouts,
  syncMyDirectDeposit,
} from "@/features/owner-payouts/owner-payouts.data";
import { getRegionChoices } from "@/features/settings/regions.data";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";

export const metadata: Metadata = { title: "Earnings · Owner portal" };

/**
 * Earnings (PORTALS 9.12), the Owner role only: how they're paid (at the top
 * until it's set up), the next payout, paid this year and what's still
 * coming, the months behind and ahead, each boat, and a statement by month
 * where every charter carries one payout word and its sentence (8.7).
 *
 * The figures are worded to be true together: a charter that has sailed
 * and waits for its payout is "coming to you" (in the figures, By boat and
 * its month's header), not missing from all of them. Beside the next
 * payout, the figure is what comes after it ("After that").
 */
export default async function OwnerEarningsPage({
  searchParams,
}: {
  searchParams: Promise<{ stripe?: string }>;
}) {
  await requireOwnerPortal();
  const [view, { stripe }] = await Promise.all([getMyOwnerView(), searchParams]);
  if (!view.canSeeMoney) redirect("/owner");
  const [boats, charters, setup, payouts, regions] = await Promise.all([
    getMyBoats(),
    getMyCharters(),
    // Back from Stripe's setup pages: read where it stands (what we have if Stripe is down).
    // Never in "Open as owner": it's read-only.
    stripe === "return" && !view.viewOnly
      ? syncMyDirectDeposit().catch(() => getMyPayoutSetup())
      : getMyPayoutSetup(),
    getMyPayouts(),
    getRegionChoices(),
  ]);
  const now = new Date();
  const { kpis } = buildOwnerAnalytics(charters, boats, now);
  const { year } = kpis;
  const next = nextPayout(charters, now);
  // With no payout day ahead, the figure is everything coming, money already sending too.
  const afterNextCents = next ? afterNextPayoutCents(charters, next) : kpis.comingToYouCents;
  const byBoat = earningsByBoat(charters, boats, now);
  const months = buildStatement(charters);
  const how = { method: setup.payoutMethod, bankLast4: setup.stripeBankLast4 };
  const setUp =
    setup.payoutMethod === "ZELLE"
      ? Boolean(setup.zelleContact)
      : setup.payoutMethod === "STRIPE" && setup.stripeReady;
  const booked = charters.filter((c) => c.status !== "REQUEST");
  const statementMonths = statementMonthOptions({
    now,
    timezones: regions.filter((r) => r.isActive).map((r) => r.timezone),
    earliest:
      booked.length > 0 ? new Date(Math.min(...booked.map((c) => c.startsAt.getTime()))) : null,
  });
  const setupCard = (
    <PayoutSetupCard setup={setup} linkExpired={stripe === "refresh"} readOnly={view.viewOnly} />
  );

  // By boat only says something new with two boats or more; with one it repeats the figures.
  const byBoatPanel =
    boats.length > 1 && byBoat.length > 0 ? (
      <GlassPanel title="By boat">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[13px] text-muted-foreground *:align-bottom">
              <th className="pb-2 font-medium">Boat</th>
              {/* The money headers stay on one line; the boat's name wraps instead. */}
              <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Paid in {year}</th>
              <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">Coming</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-glass-border">
            {byBoat.map((b) => (
              <tr key={b.boatId}>
                <td className="py-2.5">
                  <span className="block font-medium text-foreground">{b.boatName}</span>
                  {b.model ? (
                    <span className="block text-xs text-muted-foreground">{b.model}</span>
                  ) : null}
                </td>
                <td className="py-2.5 pl-3 text-right font-semibold text-foreground tabular-nums">
                  {formatCentsAsWholeDollars(b.paidThisYearCents)}
                </td>
                <td className="py-2.5 pl-3 text-right text-foreground tabular-nums">
                  {formatCentsAsWholeDollars(b.comingCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </GlassPanel>
    ) : null;

  const download = <StatementDownload months={statementMonths} />;

  return (
    <GlassPage width="site">
      <GlassHeader title="Earnings" />
      <div className="flex flex-col gap-5">
        {setUp ? null : setupCard}

        <GlassPanel flush className="sm:flex-row">
          {/* No min widths: between 640 and 680px the row has to shrink, not overflow. */}
          {/* Top-aligned with GlassFigure's px-5 py-4, so the three labels share one line. */}
          <div className="flex min-w-0 flex-col justify-start gap-1 px-5 py-4 sm:flex-1">
            <p className="text-[13px] text-muted-foreground">Next payout</p>
            {next ? (
              <>
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-4xl font-bold tracking-tight text-success tabular-nums">
                    {formatCentsAsWholeDollars(next.amountCents)}
                  </span>
                  <span className="text-[15px] font-medium text-foreground">
                    {ownerDay(next.on, next.timezone, now)}
                  </span>
                </p>
                <p className="text-[13px] text-muted-foreground">{payoutHow(how)}</p>
              </>
            ) : (
              <>
                <p className="text-2xl font-semibold tracking-tight text-foreground">
                  Nothing to pay out yet
                </p>
                <p className="text-[13px] text-muted-foreground">
                  Each charter is paid once KOS releases it.
                </p>
              </>
            )}
          </div>
          {/* The figures beside the next payout, split by a hairline rather than boxed. */}
          <dl className="grid grid-cols-2 divide-x divide-glass-border border-t border-glass-border sm:border-t-0 sm:border-l">
            <GlassFigure
              label={`Paid in ${year}`}
              value={formatCentsAsWholeDollars(kpis.paidThisYearCents)}
              className="md:min-w-48"
            />
            {/* Beside the next payout, what comes after it, so the same money isn't said twice. */}
            <GlassFigure
              label={next ? "After that" : "Coming to you"}
              value={formatCentsAsWholeDollars(afterNextCents)}
              line={
                afterNextCents > 0 ? "Sailed or booked, not paid yet" : "Nothing else booked yet"
              }
              className="md:min-w-48"
            />
          </dl>
        </GlassPanel>

        <GlassColumns
          side={
            byBoatPanel ? (
              <>
                {byBoatPanel}
                {download}
              </>
            ) : null
          }
        >
          <EarningsChart monthly={buildMonthly(charters, now, 11, 3)} />

          {months.length === 0 ? (
            <EmptyState title="No earnings yet">
              Each charter shows here once it&apos;s booked, with when it pays you.
            </EmptyState>
          ) : (
            <GlassPanel title="Statement">
              <div className="flex flex-col gap-5">
                {months.map((month) => {
                  const paid = sumCents(month.rows.map((c) => c.paidOutCents));
                  const toCome = sumCents(month.rows.map(stillToComeCents));
                  const sameYear = month.key.startsWith(year);
                  const total =
                    [
                      paid > 0 ? `${formatCentsAsWholeDollars(paid)} paid` : null,
                      toCome > 0 ? `${formatCentsAsWholeDollars(toCome)} to come` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") ||
                    (month.totalCents > 0 ? formatCentsAsWholeDollars(month.totalCents) : null);
                  return (
                    <section key={month.key} aria-label={month.label}>
                      <header className="flex items-baseline justify-between gap-3 border-b border-glass-border pb-2">
                        <h3 className="text-sm font-semibold text-foreground">
                          {sameYear ? month.label.split(" ")[0] : month.label}
                        </h3>
                        {total ? (
                          <span className="text-[13px] text-muted-foreground tabular-nums">
                            {total}
                          </span>
                        ) : null}
                      </header>
                      <ul className="divide-y divide-glass-border">
                        {month.rows.map((c) => {
                          const words = charterPayoutWords(c, how, payouts.history, now);
                          return (
                            <li
                              key={c.id}
                              className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:gap-4"
                            >
                              <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                                <p className="min-w-0 text-sm text-foreground sm:truncate">
                                  <span className="font-medium">
                                    {formatBoatLocal(c.startsAt, c.timezone, "EEE, MMM d")} ·{" "}
                                    {c.boatName}
                                  </span>{" "}
                                  {/* The dot leads the ref, so a wrapped line never ends on "·". */}
                                  <span className="whitespace-nowrap text-muted-foreground tabular-nums">
                                    · {c.tripRef}
                                  </span>
                                </p>
                                <span className="shrink-0 font-semibold text-foreground tabular-nums">
                                  {payoutAmount(c) ?? "—"}
                                </span>
                              </div>
                              {words ? (
                                <div className="flex flex-col items-start gap-1 sm:w-72 sm:shrink-0">
                                  <ToneChip tone={words.tone}>{words.chip}</ToneChip>
                                  <p className="text-[13px] leading-snug text-muted-foreground">
                                    {words.sentence}
                                  </p>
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
            </GlassPanel>
          )}

          {byBoatPanel ? null : download}
          {setUp ? setupCard : null}
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
