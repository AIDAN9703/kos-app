import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { FleetCalendarScreen } from "@/features/trips/components/calendar/FleetCalendarScreen";
import { calendarSearchParamsCache } from "@/features/trips/components/calendar/calendar-search-params";

export const metadata: Metadata = { title: "Calendar · Broker portal" };

/**
 * The broker's Calendar (PORTALS 5.1): the admin's grid and Find a free boat,
 * read-only. Their own and the unassigned trips show the guest and open;
 * anyone else's read "Booked". Owners' names only for team brokers. An admin
 * who opens it sees the same, so they can check what brokers see.
 */
export default async function BrokerCalendarPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <FleetCalendarScreen
      params={await calendarSearchParamsCache.parse(searchParams)}
      portal="broker"
      path="/brokers/calendar"
    />
  );
}
