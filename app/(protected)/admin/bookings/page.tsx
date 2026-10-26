import { redirect } from "next/navigation";
import { calendarHref } from "@/features/trips/components/calendar/calendar-search-params";

/**
 * The old Bookings board is the Trips board now. Old links and bookmarks
 * land there; "?newBooking=true" (the old + menu) opens the trip composer,
 * and "?view=calendar&month=" (the old calendar) opens the Calendar pill on
 * that month.
 */
export default async function BookingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { newBooking, view, month } = await searchParams;
  if (newBooking === "true") redirect("/admin/trips/new");
  if (view !== "calendar") redirect("/admin/trips");
  const validMonth = typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : undefined;
  redirect(calendarHref({ month: validMonth }));
}
