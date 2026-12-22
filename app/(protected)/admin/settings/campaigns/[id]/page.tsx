import { redirect } from "next/navigation";
import { oldCampaignTarget } from "@/features/marketing/domain/old-addresses";

/** A campaign moved to the Marketing pill (2026-12-22): Marketing > Campaigns (PORTALS 3.4). */
export default async function OldSettingsCampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(oldCampaignTarget(id, query));
}
