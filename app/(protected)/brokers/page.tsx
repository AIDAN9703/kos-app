import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { SearchParams } from "nuqs/server";
import { boardParamsTarget, type RawParams } from "@/features/pipeline/domain/legacy-params";
import { TripsListScreen } from "@/features/trips/components/board/TripsListScreen";

export const metadata: Metadata = { title: "Trips · Broker portal" };

/**
 * The broker portal's Trips (PORTALS 5.1): the same list as the admin's,
 * leads included, scoped to their own and the unassigned ones to claim. The
 * doors return only those, without the company's economics.
 */
export default async function BrokerTripsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const legacy = boardParamsTarget((await searchParams) as RawParams, "/brokers");
  if (legacy) redirect(legacy);
  return <TripsListScreen portal="broker" searchParams={searchParams} />;
}
