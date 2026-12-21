import type { Metadata } from "next";
import { ComposerScreen } from "@/features/trips/components/composer/ComposerScreen";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "New trip · Admin" };

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The New trip or lead door (PORTALS 9.4): a trip, or a lead saved with no
 * boat yet. Starts from ?leadId= (or the old ?inquiryId=), ?customerId=, or
 * ?boatId=&start= (with ?length= and ?guests=) from the Calendar.
 */
export default async function NewTripPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.newTrip);
  return <ComposerScreen params={await searchParams} portal="admin" path="/admin/trips/new" />;
}
