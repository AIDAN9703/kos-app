import { createSearchParamsCache, parseAsString, parseAsStringLiteral } from "nuqs/server";
import { MONEY_TABS, type MoneyTab } from "../money.types";

/**
 * Money's URL state: ?tab=collect|pay|commissions|report, To collect by
 * default (an unknown tab falls back to it), and ?month=YYYY-MM for the
 * Report and the Commissions payroll.
 */
export const moneySearchParams = {
  tab: parseAsStringLiteral(MONEY_TABS).withDefault("collect"),
  month: parseAsString,
};

export const moneySearchParamsCache = createSearchParamsCache(moneySearchParams);

export const moneyTabHref = (tab: MoneyTab) => `/admin/money?tab=${tab}`;

/** The Report for a month ("YYYY-MM"). */
export const reportHref = (month: string) => `/admin/money?tab=report&month=${month}`;

/** The Report's CSV for a month. */
export const reportCsvHref = (month: string) => `/admin/money/export?month=${month}`;
