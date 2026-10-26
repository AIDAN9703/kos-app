import { redirect } from "next/navigation";
import { leadsListTarget, type RawParams } from "@/features/pipeline/domain/legacy-params";

/** The broker's leads are the New lane of their Trips now (PORTALS 5.2). */
export default async function BrokerInquiriesPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  redirect(leadsListTarget(await searchParams, "/brokers", "/brokers/trips/new"));
}
