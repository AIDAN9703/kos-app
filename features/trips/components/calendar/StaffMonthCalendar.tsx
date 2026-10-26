import { getStaffCalendar } from "@/features/trips/calendar.data";
import type { RegionId } from "@/shared/domain/values";
import { gridQueryRange, monthGridDays, resolveMonth } from "./calendar-days";
import { MonthCalendarView } from "./MonthCalendarView";

/**
 * The admin month calendar, on the Calendar pill (/admin/calendar, with
 * ?month= and ?region=). Completed trips are on it; Lost and Cancelled ones
 * aren't (their dates are free). Wave 2 replaces it with the boats × days
 * grid (PORTALS 9.5).
 *
 *   <StaffMonthCalendar month={params.month} regionId={params.region} />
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
