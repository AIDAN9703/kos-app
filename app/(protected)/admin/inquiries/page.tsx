import { redirect } from "next/navigation";
import { leadsListTarget, type RawParams } from "@/features/pipeline/domain/legacy-params";

/**
 * Inquiries are Leads now, in Trips' New lane (PORTALS 9.2). Old links and
 * bookmarks keep their query string, and ?log=true opens the New trip or lead
 * door, in one hop.
 */
export default async function InquiriesPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  redirect(leadsListTarget(await searchParams, "/admin/trips", "/admin/trips/new"));
}
