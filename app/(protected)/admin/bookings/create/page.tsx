import { redirect } from "next/navigation";
import { oneParam, pageError } from "@/shared/lib/utils/page-errors";
import { resolveLegacyAdminLink } from "@/features/trips/trip.data";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The old "new booking" page: the trip composer. ?dealId= (pricing an old
 * inquiry) converts that inquiry, or opens the trip it already became;
 * ?date= starts the trip on that day.
 */
export default async function LegacyCreateBookingPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const dealId = oneParam(params.dealId);
  const date = oneParam(params.date);
  if (dealId) {
    const target = await resolveLegacyAdminLink(dealId).catch(
      pageError(`/admin/bookings/create?dealId=${encodeURIComponent(dealId)}`)
    );
    if (target?.startsWith("/admin/trips/leads/")) {
      redirect(`/admin/trips/new?inquiryId=${encodeURIComponent(target.split("/").pop() ?? "")}`);
    }
    if (target) redirect(target);
  }
  redirect(date ? `/admin/trips/new?date=${encodeURIComponent(date)}` : "/admin/trips/new");
}
