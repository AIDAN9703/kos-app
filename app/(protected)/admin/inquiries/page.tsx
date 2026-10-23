import type { SearchParams } from "nuqs/server";
import { InquiriesScreen } from "@/features/inquiries/components/InquiriesScreen";

/** Every question from the website, the marketplaces and the team (rule 5). */
export default function InquiriesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <InquiriesScreen portal="admin" searchParams={searchParams} />;
}
