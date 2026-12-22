import type { Metadata } from "next";
import { getMarketingOverview } from "@/features/marketing/marketing.data";
import { MarketingNumbers } from "@/features/marketing/components/MarketingNumbers";
import { SenderCard } from "@/features/marketing/components/SenderCard";
import { NewCampaignButton } from "@/features/marketing/components/NewCampaignButton";
import { CampaignsTable } from "@/features/marketing/components/CampaignsTable";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { GlassColumns, GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Campaigns · Marketing · Admin" };

/**
 * Marketing > Campaigns: email broadcasts, with the mailing list's numbers
 * and the sender beside them. The people on the list, and importing one,
 * are on Mailing list: one home each.
 */
export default async function CampaignsPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const { summary, campaigns, mailingAddress, canEditAddress, from } = await getMarketingOverview();
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader title="Campaigns" actions={<NewCampaignButton />} />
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
      </SectionFrame>
    </GlassPage>
  );
}
