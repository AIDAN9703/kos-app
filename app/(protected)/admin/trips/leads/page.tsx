import type { SearchParams } from "nuqs/server";
import { InquiriesScreen } from "@/features/inquiries/components/InquiriesScreen";

/**
 * Leads: every question from the website, the marketplaces and the team
 * (rule 5), under the Trips pill with the Trips · Leads switch. ?log=true
 * opens Log a lead. Wave 2 makes leads the board's first lane.
 */
export default function LeadsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <InquiriesScreen portal="admin" searchParams={searchParams} />;
}
