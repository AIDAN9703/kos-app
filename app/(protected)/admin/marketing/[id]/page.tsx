import { redirect } from "next/navigation";

/** A campaign moved behind the gear: Settings > Campaigns (PORTALS 3.4). */
export default async function OldCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/settings/campaigns/${encodeURIComponent(id)}`);
}
