import {
  createSearchParamsCache,
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
} from "nuqs/server";
import { GRID_RANGES } from "@/features/availability/domain/fleet-calendar";
import { BOAT_SIZES } from "@/features/availability/fleet.types";
import { isMonth } from "@/shared/domain/local-time";
import { REGION_IDS } from "@/shared/domain/values";

/**
 * The Calendar pill's URL state (/admin/calendar, PORTALS 9.5):
 * - the grid: `from` (its first day, yyyy-MM-dd; today when empty) and
 *   `range` (14 days when empty, `week` or `month`)
 * - the filters: `region`, `size` and `owner` (an owner account)
 * - Find a free boat: `date`, `at` (the start, "10:00"), `len` ("4" or
 *   "day") and `guests`. With `date` set, Find is on.
 */
export const calendarSearchParams = {
  from: parseAsString,
  range: parseAsStringLiteral(GRID_RANGES),
  region: parseAsStringLiteral(REGION_IDS),
  size: parseAsStringLiteral(BOAT_SIZES),
  owner: parseAsString,
  date: parseAsString,
  at: parseAsString,
  len: parseAsString,
  guests: parseAsInteger,
};

export const calendarSearchParamsCache = createSearchParamsCache(calendarSearchParams);

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * /admin/calendar for an old link: the board's ?view=calendar or the old
 * Bookings calendar, whose `month` ("2026-11") opens that month's grid, and
 * whose `region` carries over.
 */
export function calendarHref(params: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  const month = first(params.month);
  const region = first(params.region);
  if (isMonth(month)) {
    query.set("from", `${month}-01`);
    query.set("range", "month");
  }
  if (region) query.set("region", region);
  const qs = query.toString();
  return qs ? `/admin/calendar?${qs}` : "/admin/calendar";
}
