import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { NewPostButton } from "@/features/marketing/components/posts/NewPostButton";
import { CampaignCalendar } from "@/features/marketing/components/suite/CampaignCalendar";
import { newCampaignPath } from "@/features/marketing/components/suite/suite-words";
import { getMarketingCalendar } from "@/features/marketing/marketing.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { Button } from "@/shared/components/ui/button";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Calendar · Marketing · Admin" };

/** Marketing > Calendar: a month of campaigns, social posts and offers (?month=2026-12; this month without one). */
export default async function MarketingCalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const { calendar, campaigns } = await getMarketingCalendar((await searchParams).month);
  const readAt = new Date();
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader
          title="Calendar"
          actions={
            <>
              <NewPostButton campaigns={campaigns} readAt={readAt} />
              {/* In words on a phone too: beside New post, a plus alone wouldn't say what it adds. */}
              <Button asChild size="pill">
                <Link href={newCampaignPath()}>
                  <Plus />
                  New campaign
                </Link>
              </Button>
            </>
          }
        />
        <CampaignCalendar calendar={calendar} campaigns={campaigns} readAt={readAt} />
      </SectionFrame>
    </GlassPage>
  );
}
