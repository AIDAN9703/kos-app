import { redirect } from "next/navigation";

/** An owner's page is the owner face now (PORTALS 3.4). */
export default async function OwnerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/people/owners/${encodeURIComponent(id)}`);
}
