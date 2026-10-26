import type { SearchParams } from "nuqs/server";
import { FleetCalendarScreen } from "@/features/trips/components/calendar/FleetCalendarScreen";
import { calendarSearchParamsCache } from "@/features/trips/components/calendar/calendar-search-params";

/**
 * The Calendar pill (PORTALS 9.5): Find a free boat, then every boat by day
 * (?from=, ?range=14|week|month) with its trips, holds, blocks and imported
 * events, filtered by ?region=, ?size= and ?owner=. Find is ?date=, ?at=,
 * ?len= and ?guests=.
 */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <FleetCalendarScreen params={await calendarSearchParamsCache.parse(searchParams)} />;
}
