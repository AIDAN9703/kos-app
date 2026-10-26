import type { SearchParams } from "nuqs/server";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { CalendarRegionFilter } from "@/features/trips/components/calendar/CalendarRegionFilter";
import { calendarSearchParamsCache } from "@/features/trips/components/calendar/calendar-search-params";
import { StaffMonthCalendar } from "@/features/trips/components/calendar/StaffMonthCalendar";
import { getRegionChoices } from "@/features/settings/regions.data";

/**
 * The Calendar pill: every trip, hold, block and imported event by month
 * (?month=), for one region or all (?region=). Until wave 2 builds the
 * boats × days grid with Find a free boat (PORTALS 9.5), it's the month
 * calendar that lived on the Trips board (?view=calendar redirects here).
 */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [{ month, region }, regions] = await Promise.all([
    calendarSearchParamsCache.parse(searchParams),
    getRegionChoices(),
  ]);
  return (
    <GlassPage fill compact>
      <AdminListShell toolbar={<GlassHeader title="Calendar" actions={<CalendarRegionFilter regions={regions} />} />}>
        <StaffMonthCalendar month={month} regionId={region} />
      </AdminListShell>
    </GlassPage>
  );
}
