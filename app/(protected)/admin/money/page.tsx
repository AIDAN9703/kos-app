import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { MoneyScreen } from "@/features/money/components/MoneyScreen";
import { moneySearchParamsCache } from "@/features/money/components/money-search-params";

export const metadata: Metadata = { title: "Money · Admin" };

/** Money: To collect, To pay, Commissions and Report (?tab=collect|pay|commissions|report, ?month=YYYY-MM). */
export default async function MoneyPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { tab, month } = await moneySearchParamsCache.parse(searchParams);
  return <MoneyScreen tab={tab} month={month} />;
}
