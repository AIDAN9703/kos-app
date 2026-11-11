import { revalidatePath } from "next/cache";

/** Refreshes a trip's staff and broker pages and the lists it shows on. */
export function revalidateTrip(tripId: string) {
  revalidatePath(`/admin/trips/${tripId}`);
  revalidatePath(`/brokers/trips/${tripId}`);
  revalidatePath("/admin/trips");
  revalidatePath("/brokers");
}
