import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { SearchParams } from "nuqs/server";
import { boardParamsTarget, type RawParams } from "@/features/pipeline/domain/legacy-params";
import { TripsListScreen } from "@/features/trips/components/board/TripsListScreen";
import { calendarHref } from "@/features/trips/components/calendar/calendar-search-params";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Trips · Admin" };

/**
 * Trips (PORTALS 9.2): every lead and every trip in one list, from the first
 * message to Done, by lane, with the Next column. An old ?view=calendar link
 * (with its month and region) goes to the Calendar pill; an old board link
 * (?stage=) opens the lane it meant.
 */
export default async function TripsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePage(...ADMIN_PAGE_ACCESS.trips);
  const params = await searchParams;
  if (params.view === "calendar") redirect(calendarHref(params));
  const legacy = boardParamsTarget(params as RawParams, "/admin/trips");
  if (legacy) redirect(legacy);
  return <TripsListScreen portal="admin" searchParams={searchParams} />;
}
