import type { SearchParams } from "nuqs/server";
import { InquiriesScreen } from "@/features/inquiries/components/InquiriesScreen";

/** The broker's inquiries, plus the unassigned ones they can claim. */
export default function BrokerInquiriesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <InquiriesScreen portal="broker" searchParams={searchParams} />;
}
