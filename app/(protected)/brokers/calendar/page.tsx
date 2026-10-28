import type { SearchParams } from "nuqs/server";
import { FleetCalendarScreen } from "@/features/trips/components/calendar/FleetCalendarScreen";
import { calendarSearchParamsCache } from "@/features/trips/components/calendar/calendar-search-params";

/**
 * The broker's Calendar (PORTALS 5.1): the admin's grid and Find a free boat,
 * read-only. Their own and the unassigned trips show the guest and open;
 * anyone else's read "Booked". Owners' names only for team brokers.
 */
export default async function BrokerCalendarPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <FleetCalendarScreen params={await calendarSearchParamsCache.parse(searchParams)} path="/brokers/calendar" />;
}
