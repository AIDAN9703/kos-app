import { redirect } from "next/navigation";

/** A user's page is their person page now; it resolves to their customer id when they have one (PORTALS 3.4). */
export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/people/${encodeURIComponent(id)}`);
}
