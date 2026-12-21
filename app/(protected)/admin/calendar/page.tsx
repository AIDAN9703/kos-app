import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { FleetCalendarScreen } from "@/features/trips/components/calendar/FleetCalendarScreen";
import { calendarSearchParamsCache } from "@/features/trips/components/calendar/calendar-search-params";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Calendar · Admin" };

/**
 * The Calendar pill (PORTALS 9.5): Find a free boat, then every boat by day
 * (?from=, ?range=14|week|month) with its trips, holds, blocks and imported
 * events, filtered by ?region=, ?size= and ?owner=. Find is ?date=, ?at=,
 * ?len= and ?guests=.
 */
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.calendar);
  return (
    <FleetCalendarScreen
      params={await calendarSearchParamsCache.parse(searchParams)}
      portal="admin"
      path="/admin/calendar"
    />
  );
}
