import { redirect } from "next/navigation";

/** A customer's page is their person page now (PORTALS 3.4). */
export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/people/${encodeURIComponent(id)}`);
}
