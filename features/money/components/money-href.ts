import { periodParam, type PeriodPick } from "@/shared/domain/period";
import type { RegionId } from "@/shared/domain/values";
import type { MoneyTab } from "../money.types";

/** Links into Money, client-safe (no nuqs): a tab, Financials for a period, its CSV. */

export const moneyTabHref = (tab: MoneyTab) => `/admin/money?tab=${tab}`;

/** The ?period and ?region a page is scoped by: Financials', its CSV's and the dashboard's. */
export const periodQuery = (period: PeriodPick, regionId: RegionId | null) =>
  `period=${periodParam(period)}${regionId ? `&region=${regionId}` : ""}`;

/** Financials for a period, in one region or all of them. */
export const financialsHref = (period: PeriodPick, regionId: RegionId | null = null) =>
  `/admin/money?tab=financials&${periodQuery(period, regionId)}`;

/** Financials' CSV for a period and region. */
export const financialsCsvHref = (period: PeriodPick, regionId: RegionId | null) =>
  `/admin/money/export?${periodQuery(period, regionId)}`;
