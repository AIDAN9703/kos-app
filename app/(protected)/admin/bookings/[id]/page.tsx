import { notFound, redirect } from "next/navigation";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { resolveLegacyAdminLink } from "@/features/trips/trip.data";

/** An old booking link: the trip (or inquiry) it became. */
export default async function LegacyAdminBookingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const target = await resolveLegacyAdminLink(id).catch(pageError(`/admin/bookings/${id}`));
  if (!target) notFound();
  redirect(target);
}
