import { redirect } from "next/navigation";
import { oldPostTarget } from "@/features/marketing/domain/old-addresses";

/** A post's page moved to the Marketing pill (2026-12-22): Marketing > Blog (PORTALS 3.4). */
export default async function OldSettingsEditPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(oldPostTarget(id, query));
}
