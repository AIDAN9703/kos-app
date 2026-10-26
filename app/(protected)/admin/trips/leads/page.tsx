import { redirect } from "next/navigation";
import { leadsListTarget, type RawParams } from "@/features/pipeline/domain/legacy-params";

/**
 * Leads are Trips' New lane now (PORTALS 9.2): wave 1's leads list goes there
 * with its search and filters, and ?log=true (the old Log a lead) opens the
 * New trip or lead door.
 */
export default async function LeadsPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  redirect(leadsListTarget(await searchParams, "/admin/trips", "/admin/trips/new"));
}
