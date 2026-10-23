import type { SearchParams } from "nuqs/server";
import { TripsBoardScreen } from "@/features/trips/components/board/TripsBoardScreen";
import { StaffMonthCalendar } from "@/features/trips/components/calendar/StaffMonthCalendar";

/**
 * Every trip, by stage: Requested to Completed, with claim and assign. The
 * admin calendar (features/trips/components/calendar) mounts here as
 * `calendar`, at ?view=calendar&month=, with the board's region filter;
 * without it the board shows the table.
 */
export default function TripsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <TripsBoardScreen
      portal="admin"
      searchParams={searchParams}
      calendar={(p) => <StaffMonthCalendar month={p.month} regionId={p.region} />}
    />
  );
}
