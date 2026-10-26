import type { SearchParams } from "nuqs/server";
import { MoneyScreen } from "@/features/money/components/MoneyScreen";
import { moneySearchParamsCache } from "@/features/money/components/money-search-params";

/** Money: every dollar someone has to act on, as To collect and To pay (?tab=collect|pay). */
export default async function MoneyPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { tab } = await moneySearchParamsCache.parse(searchParams);
  return <MoneyScreen tab={tab} />;
}
