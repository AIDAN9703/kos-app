import type { Metadata } from "next";
import Link from "next/link";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { CampaignsTable } from "@/features/marketing/components/CampaignsTable";
import { SenderCard } from "@/features/marketing/components/SenderCard";
import { newCampaignPath } from "@/features/marketing/components/suite/suite-words";
import { WelcomePanel } from "@/features/marketing/components/suite/WelcomePanel";
import { getCampaignsPage } from "@/features/marketing/marketing.data";
import { getWelcomeEmail } from "@/features/marketing/welcome.data";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import { Button } from "@/shared/components/ui/button";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Campaigns · Marketing · Admin" };

/**
 * Marketing > Campaigns: every email, then the one that sends itself (the welcome email) and who
 * they come from, whose mailing address is set here. With none yet, the one gold button is in the
 * empty state instead of the title row.
 */
export default async function CampaignsPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const [{ campaigns, mailingAddress, canEditAddress, from }, welcome] = await Promise.all([
    getCampaignsPage(),
    getWelcomeEmail(),
  ]);
  const none = campaigns.length === 0;
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader
          title="Campaigns"
          actions={none ? null : <SectionNewButton label="New campaign" href={newCampaignPath()} />}
        />
        <div className="flex flex-col gap-5">
          {none ? (
            <EmptyState
              title="No campaigns yet"
              action={
                <Button asChild size="next">
                  <Link href={newCampaignPath()}>New campaign</Link>
                </Button>
              }
            >
              Write an email once, and everyone on your mailing list gets it.
            </EmptyState>
          ) : (
            <CampaignsTable campaigns={campaigns} now={new Date()} />
          )}
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <WelcomePanel welcome={welcome} />
            <SenderCard from={from} mailingAddress={mailingAddress} canEdit={canEditAddress} />
          </div>
        </div>
      </SectionFrame>
    </GlassPage>
  );
}
