import { redirect } from "next/navigation";

/** Editing a boat happens on its boat page now, row by row (PORTALS wave 3). */
export default async function BoatEditRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/boats/${encodeURIComponent(id)}`);
}
