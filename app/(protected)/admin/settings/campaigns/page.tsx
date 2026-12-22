import { redirect } from "next/navigation";
import { oldCampaignsTarget } from "@/features/marketing/domain/old-addresses";

/** Campaigns moved to the Marketing pill (2026-12-22): Marketing > Campaigns (PORTALS 3.4). */
export default async function OldSettingsCampaignsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldCampaignsTarget(await searchParams));
}
