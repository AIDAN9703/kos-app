import { getMarketingOverview } from "@/features/marketing/marketing.data";
import { MarketingNumbers } from "@/features/marketing/components/MarketingNumbers";
import { SenderCard } from "@/features/marketing/components/SenderCard";
import { NewCampaignButton } from "@/features/marketing/components/NewCampaignButton";
import { CampaignsTable } from "@/features/marketing/components/CampaignsTable";
import { SettingsTabs } from "@/features/settings/components/SettingsTabs";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

/**
 * Settings > Campaigns: email broadcasts. The people on the mailing list,
 * and importing a list, are in People (?list=email): one home each.
 */
export default async function CampaignsPage() {
  const { summary, campaigns, mailingAddress, from } = await getMarketingOverview();
  return (
    <GlassPage compact>
      <GlassHeader
        title="Settings"
        actions={<NewCampaignButton />}
      />
      <SettingsTabs />
      <div className="flex flex-col gap-4">
        <MarketingNumbers summary={summary} />
        <SenderCard from={from} mailingAddress={mailingAddress} />
        <CampaignsTable campaigns={campaigns} />
      </div>
    </GlassPage>
  );
}
