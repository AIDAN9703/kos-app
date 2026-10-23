import { TripPageScreen } from "@/features/trips/components/trip-page/TripPageScreen";

/** One trip: its boats, crew, money, payments and story. */
export default async function AdminTripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TripPageScreen id={id} path={`/admin/trips/${id}`} />;
}
