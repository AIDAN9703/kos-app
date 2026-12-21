import { unstable_rethrow } from "next/navigation";
import { CommissionsTab } from "@/features/commissions/components/CommissionsTab";
import { getCommissionsOwedCents } from "@/features/commissions/commissions.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SegmentedNav } from "@/shared/admin/filters";
import { AccessDenied } from "@/shared/lib/errors";
import { can, requireAuth } from "@/shared/lib/utils/auth-utils";
import { moneyTabsFor } from "../domain/money-tabs";
import { getFinancials, getMoneyToCollect, getMoneyToPay } from "../money.data";
import type { MoneyTab } from "../money.types";
import { moneyTabHref } from "./money-href";
import { FinancialsTab } from "./FinancialsTab";
import { MoneyNote } from "./MoneyRow";
import { ToCollectList } from "./ToCollectList";
import { ToPayList } from "./ToPayList";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";

type Loaded<T> = { ok: true; data: T } | { ok: false };

/**
 * A tab's data, or a failure the tab shows with Retry (the other tab still
 * loads). Access errors and Next's redirects aren't caught: a tab is only
 * asked for when the viewer may open it (moneyTabsFor).
 */
async function load<T>(work: Promise<T>, what: string): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await work };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AccessDenied) throw error;
    console.error(`[Money] Couldn't load ${what}`, error);
    return { ok: false };
  }
}

/** A tab's total, in whole dollars like the others: "To collect · $9,804"; nothing at $0. */
const withTotal = (label: string, cents: number | null) =>
  cents ? `${label} · ${formatCentsAsWholeDollars(cents)}` : label;

/**
 * Money (PORTALS 9.9): To collect, To pay, Commissions and Financials, as
 * pill tabs (the first three carry their totals). The lists are glass panels
 * of rows, each only when it has rows, most urgent first. Only the open
 * tab's list is built in full; To pay asks Stripe for the balance only when
 * it's open, and Financials loads only on its own tab. Each tab loads, and
 * shows, only for a viewer who holds its permission (MONEY_TAB_ACCESS): a
 * missing one leaves its tab out, and an address to it says so plainly.
 */
export async function MoneyScreen({
  tab,
  month,
  period,
  region,
}: {
  tab: MoneyTab;
  month: string | null;
  period: string | null;
  region: string | null;
}) {
  const { user } = await requireAuth();
  const tabs = moneyTabsFor((request) => can(user, request));
  const may = (t: MoneyTab) => tabs.includes(t);
  const [collect, pay, commissions, financials] = await Promise.all([
    may("collect") ? load(getMoneyToCollect(), "To collect") : null,
    may("pay") ? load(getMoneyToPay({ checkStripe: tab === "pay" }), "To pay") : null,
    may("commissions") ? load(getCommissionsOwedCents(), "commissions owed") : null,
    tab === "financials" && may("financials")
      ? load(getFinancials({ period, region }), "the financials")
      : null,
  ]);
  const totals: Record<MoneyTab, string> = {
    collect: withTotal("To collect", collect?.ok ? collect.data.totalCents : null),
    pay: withTotal("To pay", pay?.ok ? pay.data.zelleCents + pay.data.releaseCents : null),
    commissions: withTotal("Commissions", commissions?.ok ? commissions.data : null),
    financials: "Financials",
  };

  return (
    <GlassPage>
      <GlassHeader
        title="Money"
        actions={
          <SegmentedNav
            label="Money"
            fill
            activeHref={moneyTabHref(tab)}
            links={tabs.map((t) => ({ href: moneyTabHref(t), label: totals[t] }))}
            // On a phone the pills share the column's width (fill) and scroll in their track
            // when the totals are long. The header's actions row is only as wide as what's in
            // it, so the track asks for the screen's width and its own max-w-full holds it to
            // the column: edge to edge of the content, never past it beside a scrollbar.
            className="max-sm:w-screen"
          />
        }
      />
      <div className="flex flex-col gap-5">
        {!may(tab) ? (
          <MoneyNote>This part of Money isn&apos;t open to you.</MoneyNote>
        ) : tab === "collect" ? (
          collect?.ok ? (
            <ToCollectList data={collect.data} />
          ) : (
            <MoneyNote retryHref={moneyTabHref("collect")}>
              Couldn&apos;t load what guests owe
            </MoneyNote>
          )
        ) : tab === "pay" ? (
          pay?.ok ? (
            <ToPayList data={pay.data} />
          ) : (
            <MoneyNote retryHref={moneyTabHref("pay")}>
              Couldn&apos;t load what there is to pay
            </MoneyNote>
          )
        ) : tab === "commissions" ? (
          <CommissionsTab searchParams={{ month: month ?? undefined }} />
        ) : financials?.ok ? (
          <FinancialsTab data={financials.data} />
        ) : (
          <MoneyNote retryHref={moneyTabHref("financials")}>
            Couldn&apos;t load the financials
          </MoneyNote>
        )}
      </div>
    </GlassPage>
  );
}
