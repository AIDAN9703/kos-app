import { CommissionsTab } from "@/features/commissions/components/CommissionsTab";
import { getCommissionsOwedCents } from "@/features/commissions/commissions.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SegmentedNav } from "@/shared/admin/filters";
import { AccessDenied } from "@/shared/lib/errors";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { getMoneyReport, getMoneyToCollect, getMoneyToPay } from "../money.data";
import type { MoneyTab } from "../money.types";
import { moneyTabHref } from "./money-search-params";
import { MoneyNote } from "./MoneyRow";
import { ReportTab } from "./ReportTab";
import { ToCollectList } from "./ToCollectList";
import { ToPayList } from "./ToPayList";

type Loaded<T> = { ok: true; data: T } | { ok: false };

/** A tab's data, or a failure the tab shows with Retry (the other tab still loads). Access errors aren't caught. */
async function load<T>(work: Promise<T>, what: string): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await work };
  } catch (error) {
    if (error instanceof AccessDenied) throw error;
    console.error(`[Money] Couldn't load ${what}`, error);
    return { ok: false };
  }
}

/** A tab's total: "To collect · $9,804" in whole dollars, a commission total to the cent. */
const withTotal = (label: string, cents: number | null, showCents = false) =>
  cents ? `${label} · ${formatCentsAsCurrency(cents, { showCents })}` : label;

/**
 * Money (PORTALS 9.9): To collect, To pay, Commissions and Report, as pill
 * tabs that carry their totals. The lists are glass panels of rows, each
 * only when it has rows, most urgent first. Only the open tab's list is
 * built in full; To pay asks Stripe for the balance only when it's open.
 */
export async function MoneyScreen({ tab, month }: { tab: MoneyTab; month: string | null }) {
  const [collect, pay, commissions, report] = await Promise.all([
    load(getMoneyToCollect(), "To collect"),
    load(getMoneyToPay({ checkStripe: tab === "pay" }), "To pay"),
    load(getCommissionsOwedCents(), "commissions owed"),
    tab === "report" ? load(getMoneyReport(month), "the report") : Promise.resolve(null),
  ]);

  return (
    <GlassPage compact>
      <GlassHeader
        title="Money"
        actions={
          // On a phone the pills scroll sideways out to the screen's edges, not clipped at the gutter.
          <div className="-mx-4 max-w-[calc(100%+2rem)] overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-1 sm:max-w-full sm:px-1">
            <SegmentedNav
              label="Money"
              activeHref={moneyTabHref(tab)}
              links={[
                {
                  href: moneyTabHref("collect"),
                  label: withTotal("To collect", collect.ok ? collect.data.totalCents : null),
                },
                {
                  href: moneyTabHref("pay"),
                  label: withTotal("To pay", pay.ok ? pay.data.zelleCents : null),
                },
                {
                  href: moneyTabHref("commissions"),
                  label: withTotal("Commissions", commissions.ok ? commissions.data : null, true),
                },
                { href: moneyTabHref("report"), label: "Report" },
              ]}
            />
          </div>
        }
      />
      <div className="flex flex-col gap-5">
        {tab === "collect" ? (
          collect.ok ? (
            <ToCollectList data={collect.data} />
          ) : (
            <MoneyNote retryHref={moneyTabHref("collect")}>
              Couldn&apos;t load what guests owe
            </MoneyNote>
          )
        ) : tab === "pay" ? (
          pay.ok ? (
            <ToPayList data={pay.data} />
          ) : (
            <MoneyNote retryHref={moneyTabHref("pay")}>
              Couldn&apos;t load what there is to pay
            </MoneyNote>
          )
        ) : tab === "commissions" ? (
          <CommissionsTab searchParams={{ month: month ?? undefined }} />
        ) : report?.ok ? (
          <ReportTab report={report.data} />
        ) : (
          <MoneyNote retryHref={moneyTabHref("report")}>Couldn&apos;t load the report</MoneyNote>
        )}
      </div>
    </GlassPage>
  );
}
