import type { MyTripSummary } from "@/features/trips/my-trips.types";
import { tripStatus } from "../../trip-presentation";
import { Chip } from "../Chip";

/** The trip's status chip, in the guest's words (tripStatus). An overdue balance wins. */
export function TripStatusBadge({
  trip,
}: {
  trip: Pick<MyTripSummary, "stage" | "balanceCents"> & { overdue?: boolean };
}) {
  const { label, tone } = tripStatus(trip);
  return <Chip tone={tone}>{label}</Chip>;
}
