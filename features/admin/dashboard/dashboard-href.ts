import { periodQuery } from "@/features/money/components/money-href";
import type { PeriodPick } from "@/shared/domain/period";
import type { RegionId } from "@/shared/domain/values";

/** The dashboard for a period, in one region or all of them: /admin?period=2026-11&region=miami. */
export const dashboardHref = (period: PeriodPick, regionId: RegionId | null = null) =>
  `/admin?${periodQuery(period, regionId)}`;
