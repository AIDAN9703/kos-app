import { redirect } from "next/navigation";
import type { SearchParams } from "nuqs/server";
import { TripsBoardScreen } from "@/features/trips/components/board/TripsBoardScreen";
import { calendarHref } from "@/features/trips/components/calendar/calendar-search-params";

/**
 * Every trip, by stage: Requested to Completed, with claim and assign, and
 * the Trips · Leads switch. The month calendar moved to the Calendar pill:
 * an old ?view=calendar link (with its month and region) goes there.
 */
export default async function TripsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  if (params.view === "calendar") redirect(calendarHref(params));
  return <TripsBoardScreen portal="admin" searchParams={searchParams} />;
}
