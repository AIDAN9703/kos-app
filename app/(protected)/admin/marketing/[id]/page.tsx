import { redirect } from "next/navigation";
import { oldCampaignTarget } from "@/features/marketing/domain/old-addresses";

/**
 * An old campaign address (/admin/marketing/<id>, before 2026-12-21): the
 * campaign under Marketing > Campaigns, keeping the query (PORTALS 3.4).
 * Next.js matches a static segment before a dynamic one, so the sections
 * beside this folder (calendar, campaigns, offers, mailing-list, blog), the
 * welcome email and the old contacts page are never taken for a campaign's
 * id. Keep them static folders.
 */
export default async function OldCampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(oldCampaignTarget(id, query));
}
