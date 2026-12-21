import type { Metadata } from "next";
import { TripPageScreen } from "@/features/trips/components/trip-page/TripPageScreen";
import { getTripPage } from "@/features/trips/trip.data";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

/** "KOS-1005 · Aidan Alexander · Admin": the same read as the page (cached). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const trip = await getTripPage(id, "admin").catch(() => null);
  return {
    title: trip
      ? `${trip.tripRef} · ${trip.customer.name || "Unnamed guest"} · Admin`
      : "Trip · Admin",
  };
}

/** One trip: its boats, crew, money, payments and story. */
export default async function AdminTripPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage(...ADMIN_PAGE_ACCESS.trips);
  const { id } = await params;
  return <TripPageScreen id={id} path={`/admin/trips/${id}`} />;
}
