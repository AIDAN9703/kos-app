import { notFound } from "next/navigation";
import { getBoatDetail } from "@/features/boats/boat.data";
import { getBoatShowcase } from "@/features/boats/showcase/boat-showcase.data";
import { BoatShowcase } from "@/features/boats/showcase/BoatShowcase";

export default async function BoatDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const boat = await getBoatDetail(id);
  if (!boat) notFound();
  const data = await getBoatShowcase(boat);
  return <BoatShowcase boat={boat} data={data} />;
}
