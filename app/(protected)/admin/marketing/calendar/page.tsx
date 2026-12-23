import type { Metadata } from "next";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { CampaignCalendar } from "@/features/marketing/components/suite/CampaignCalendar";
import { newCampaignPath } from "@/features/marketing/components/suite/suite-words";
import { getMarketingCalendar } from "@/features/marketing/marketing.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Calendar · Marketing · Admin" };

/** Marketing > Calendar: a month of campaigns and offers (?month=2026-12; this month without one). */
export default async function MarketingCalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const calendar = await getMarketingCalendar((await searchParams).month);
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader
          title="Calendar"
          actions={<SectionNewButton label="New campaign" href={newCampaignPath()} />}
        />
        <CampaignCalendar calendar={calendar} readAt={new Date()} />
      </SectionFrame>
    </GlassPage>
  );
}
