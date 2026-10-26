import { createSearchParamsCache, parseAsStringLiteral } from "nuqs/server";
import { MONEY_TABS, type MoneyTab } from "../money.types";

/** Money's URL state: ?tab=collect|pay, To collect by default (an unknown tab falls back to it). */
export const moneySearchParams = {
  tab: parseAsStringLiteral(MONEY_TABS).withDefault("collect"),
};

export const moneySearchParamsCache = createSearchParamsCache(moneySearchParams);

export const moneyTabHref = (tab: MoneyTab) => `/admin/money?tab=${tab}`;
