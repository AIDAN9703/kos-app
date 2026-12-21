import type { Metadata } from "next";
import { getMarketingOverview } from "@/features/marketing/marketing.data";
import { MarketingNumbers } from "@/features/marketing/components/MarketingNumbers";
import { SenderCard } from "@/features/marketing/components/SenderCard";
import { NewCampaignButton } from "@/features/marketing/components/NewCampaignButton";
import { CampaignsTable } from "@/features/marketing/components/CampaignsTable";
import { SettingsTabs } from "@/features/settings/components/SettingsTabs";
import { GlassColumns, GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Campaigns · Settings · Admin" };

/**
 * Settings > Campaigns: email broadcasts, with the mailing list's numbers
 * and the sender beside them. The people on the mailing list, and importing
 * a list, are in People (?list=email): one home each.
 */
export default async function CampaignsPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const { summary, campaigns, mailingAddress, canEditAddress, from } = await getMarketingOverview();
  return (
    <GlassPage>
      <GlassHeader title="Settings" />
      <SettingsTabs action={<NewCampaignButton />} />
      <GlassColumns
        sideLabel="Mailing list and sender"
        side={
          <>
            <MarketingNumbers summary={summary} />
            <SenderCard from={from} mailingAddress={mailingAddress} canEdit={canEditAddress} />
          </>
        }
      >
        <CampaignsTable campaigns={campaigns} />
      </GlassColumns>
    </GlassPage>
  );
}
