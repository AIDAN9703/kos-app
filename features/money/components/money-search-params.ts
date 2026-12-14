import { createSearchParamsCache, parseAsString, parseAsStringLiteral } from "nuqs/server";
import { MONEY_TABS } from "../money.types";

/**
 * Money's URL state: ?tab=collect|pay|commissions|financials, To collect by
 * default (an unknown tab falls back to it), ?month=YYYY-MM for the
 * Commissions payroll, and ?period=2026-11|2026|all and ?region= for
 * Financials (the door reads them, and falls back on anything else).
 */
const moneySearchParams = {
  tab: parseAsStringLiteral(MONEY_TABS).withDefault("collect"),
  month: parseAsString,
  period: parseAsString,
  region: parseAsString,
};

export const moneySearchParamsCache = createSearchParamsCache(moneySearchParams);
