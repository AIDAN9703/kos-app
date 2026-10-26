import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SegmentedNav } from "@/shared/admin/filters";
import { AccessDenied } from "@/shared/lib/errors";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { getMoneyToCollect, getMoneyToPay } from "../money.data";
import type { MoneyTab } from "../money.types";
import { moneyTabHref } from "./money-search-params";
import { MoneyNote } from "./MoneyRow";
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

/** A tab's total, in whole dollars: "To collect · $9,804". */
const withTotal = (label: string, cents: number | null) =>
  cents ? `${label} · ${formatCentsAsCurrency(cents, { showCents: false })}` : label;

/**
 * Money (PORTALS 9.9, wave 1): To collect and To pay, as pill tabs that
 * carry their totals. Commissions and Report join in wave 5. The groups are
 * glass panels of rows, each only when it has rows, most urgent first.
 */
export async function MoneyScreen({ tab }: { tab: MoneyTab }) {
  const [collect, pay] = await Promise.all([
    load(getMoneyToCollect(), "To collect"),
    load(getMoneyToPay(), "To pay"),
  ]);

  return (
    <GlassPage compact>
      <GlassHeader
        title="Money"
        actions={
          <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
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
            <MoneyNote retryHref={moneyTabHref("collect")}>Couldn&apos;t load what guests owe.</MoneyNote>
          )
        ) : pay.ok ? (
          <ToPayList data={pay.data} />
        ) : (
          <MoneyNote retryHref={moneyTabHref("pay")}>Couldn&apos;t load owner pay.</MoneyNote>
        )}
      </div>
    </GlassPage>
  );
}
