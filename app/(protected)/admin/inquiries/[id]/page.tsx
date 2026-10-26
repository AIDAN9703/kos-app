import { redirect } from "next/navigation";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { resolveLegacyAdminLink } from "@/features/trips/trip.data";

/**
 * An old inquiry link (emails, alerts, bookmarks) opens the lead under Trips,
 * and a lead that became a trip opens that trip (PORTALS 3.4). The lead page
 * itself stays reachable for converted leads: the trip's "Open the lead"
 * goes there.
 */
export default async function InquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const target = await resolveLegacyAdminLink(id).catch(pageError(`/admin/inquiries/${id}`));
  redirect(target ?? `/admin/trips/leads/${encodeURIComponent(id)}`);
}
