import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { MoneyScreen } from "@/features/money/components/MoneyScreen";
import { moneySearchParamsCache } from "@/features/money/components/money-search-params";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Money · Admin" };

/** Money: To collect, To pay, Commissions and Financials (?tab=collect|pay|commissions|financials, ?month=YYYY-MM, ?period=, ?region=). */
export default async function MoneyPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePage(...ADMIN_PAGE_ACCESS.money);
  const { tab, month, period, region } = await moneySearchParamsCache.parse(searchParams);
  return <MoneyScreen tab={tab} month={month} period={period} region={region} />;
}
