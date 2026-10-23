import { redirect } from "next/navigation";

import { resolveLegacyTripId } from "@/features/trips/my-trips.data";

/**
 * An old trip link (/profile/bookings/<booking id>): a single boat's booking
 * id is its trip's id, and a party boat's is a trip boat's, so both find the
 * trip. Anything else goes to My trips.
 */
export default async function OldTripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tripId = await resolveLegacyTripId(id);
  redirect(tripId ? `/profile/trips/${tripId}` : "/profile/trips");
}
