import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { MoneyScreen } from "@/features/money/components/MoneyScreen";
import { moneySearchParamsCache } from "@/features/money/components/money-search-params";

export const metadata: Metadata = { title: "Money · Admin" };

/** Money: To collect, To pay, Commissions and Financials (?tab=collect|pay|commissions|financials, ?month=YYYY-MM, ?period=, ?region=). */
export default async function MoneyPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { tab, month, period, region } = await moneySearchParamsCache.parse(searchParams);
  return <MoneyScreen tab={tab} month={month} period={period} region={region} />;
}
