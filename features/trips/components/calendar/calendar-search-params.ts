import { createSearchParamsCache, parseAsString, parseAsStringLiteral } from "nuqs/server";
import { REGION_IDS } from "@/shared/domain/values";

/**
 * The Calendar pill's URL state (/admin/calendar): the month on screen
 * ("YYYY-MM", null = this month; resolveMonth checks it) and the region
 * (null = every region). The same keys the board's ?view=calendar used, so
 * old links carry over.
 */
export const calendarSearchParams = {
  month: parseAsString,
  region: parseAsStringLiteral(REGION_IDS),
};

export const calendarSearchParamsCache = createSearchParamsCache(calendarSearchParams);

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** /admin/calendar with the month and region of an old ?view=calendar link. */
export function calendarHref(params: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  const month = first(params.month);
  const region = first(params.region);
  if (month) query.set("month", month);
  if (region) query.set("region", region);
  const qs = query.toString();
  return qs ? `/admin/calendar?${qs}` : "/admin/calendar";
}
