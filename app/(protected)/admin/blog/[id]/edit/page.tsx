import { redirect } from "next/navigation";

/** A post's page moved behind the gear: Settings > Blog (PORTALS 3.4). */
export default async function OldEditBlogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/settings/blog/${encodeURIComponent(id)}/edit`);
}
