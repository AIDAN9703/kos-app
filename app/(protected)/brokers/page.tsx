import type { SearchParams } from "nuqs/server";
import { TripsBoardScreen } from "@/features/trips/components/board/TripsBoardScreen";

/**
 * The broker portal's home: their trips plus the unassigned ones to claim,
 * by stage. The doors return only those, without the company's economics.
 */
export default function BrokerTripsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <TripsBoardScreen portal="broker" searchParams={searchParams} />;
}
