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
      <GlassHeader title="Settings" />
      <SettingsTabs />
      <div className="flex flex-col gap-4">
        <MarketingNumbers summary={summary} />
        <section aria-labelledby="campaigns-title" className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <h2
              id="campaigns-title"
              className="text-[15px] font-semibold tracking-tight text-foreground"
            >
              Campaigns
            </h2>
            <NewCampaignButton />
          </div>
          <CampaignsTable campaigns={campaigns} />
        </section>
        <SenderCard from={from} mailingAddress={mailingAddress} />
      </div>
    </GlassPage>
  );
}
