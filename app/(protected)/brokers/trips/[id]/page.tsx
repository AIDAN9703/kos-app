import type { Metadata } from "next";
import { TripPageScreen } from "@/features/trips/components/trip-page/TripPageScreen";
import { getTripPage } from "@/features/trips/trip.data";

/** "KOS-1005 · Broker portal": the same read as the page (cached). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const trip = await getTripPage(id, "broker").catch(() => null);
  return { title: trip ? `${trip.tripRef} · Broker portal` : "Trip · Broker portal" };
}

/** One of the broker's trips (or an unassigned one, to view and claim). */
export default async function BrokerTripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TripPageScreen id={id} path={`/brokers/trips/${id}`} />;
}
