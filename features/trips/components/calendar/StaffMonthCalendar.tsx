import { getStaffCalendar } from "@/features/trips/calendar.data";
import type { RegionId } from "@/shared/domain/values";
import { gridQueryRange, monthGridDays, resolveMonth } from "./calendar-days";
import { MonthCalendarView } from "./MonthCalendarView";

/**
 * The trips board's month calendar (admins): the board page mounts it as
 * its `calendar`, at ?view=calendar&month=, with the board's region filter.
 * Completed trips are on it; Lost and Cancelled ones aren't (their dates are
 * free).
 *
 *   <TripsBoardScreen portal="admin" searchParams={searchParams}
 *     calendar={(p) => <StaffMonthCalendar month={p.month} regionId={p.region} />} />
 */
export async function StaffMonthCalendar({
  month: monthParam,
  regionId,
}: {
  month: string | null | undefined;
  regionId?: RegionId | null;
}) {
  const month = resolveMonth(monthParam, new Date());
  const range = gridQueryRange(monthGridDays(month));
  const data = await getStaffCalendar({ from: range.from, to: range.to, regionId: regionId ?? null });
  return <MonthCalendarView month={month} data={data} />;
}
