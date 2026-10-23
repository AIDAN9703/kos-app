import { TripPageScreen } from "@/features/trips/components/trip-page/TripPageScreen";

/** One of the broker's trips (or an unassigned one, to view and claim). */
export default async function BrokerTripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TripPageScreen id={id} path={`/brokers/trips/${id}`} />;
}
