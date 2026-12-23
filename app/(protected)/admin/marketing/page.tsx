import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import {
  DraftsPanel,
  GetStartedPanel,
  RecentCampaignsPanel,
  ActiveOffersPanel,
  NextScheduledPanel,
  NumbersPanel,
  OverviewProblems,
} from "@/features/marketing/components/suite/overview-panels";
import { newCampaignPath } from "@/features/marketing/components/suite/suite-words";
import { getMarketingOverview } from "@/features/marketing/marketing.data";
import { withSearchParams } from "@/features/settings/domain/redirects";
import { GlassColumns, GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import {
  ADMIN_MARKETING_AREA,
  ADMIN_MARKETING_HREF,
  marketingHomeFor,
} from "@/shared/lib/constants/navigation-data";
import { can, requirePage, requireStaffPortal } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Overview · Marketing · Admin" };

/**
 * Marketing's front page, laid out as the Dashboard: what needs attention, the last 30 days in
 * numbers, then recent campaigns and drafts beside what's scheduled next and the active offers.
 * Until the first campaign goes out, the three steps to it instead, which then have the page's
 * one gold button. Someone whose Marketing starts elsewhere (a role with the blog alone) goes
 * there, keeping the query; a role with none of it hears it isn't part of theirs.
 */
export default async function MarketingOverviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireStaffPortal();
  const home = marketingHomeFor((request) => can(user, request));
  if (home && home !== ADMIN_MARKETING_HREF) redirect(withSearchParams(home, await searchParams));
  await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const overview = await getMarketingOverview();
  const { setup, problems, next, recent, drafts, liveOffers, people } = overview;
  const now = new Date();
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader
          title="Overview"
          actions={
            setup.sent ? <SectionNewButton label="New campaign" href={newCampaignPath()} /> : null
          }
        />
        <div className="flex flex-col gap-5">
          <OverviewProblems problems={problems} canAddAddress={can(user, { settings: ["edit"] })} />
          <NumbersPanel overview={overview} />
          <GlassColumns
            side={
              setup.sent || liveOffers.length > 0 ? (
                <>
                  {setup.sent ? <NextScheduledPanel next={next} now={now} /> : null}
                  <ActiveOffersPanel offers={liveOffers} now={now} />
                </>
              ) : null
            }
          >
            {setup.sent ? (
              <RecentCampaignsPanel recent={recent} now={now} />
            ) : (
              <GetStartedPanel
                peopleCount={people}
                hasOffer={setup.offer}
                canMakeOffer={can(user, { trip: ["discount"] })}
              />
            )}
            <DraftsPanel drafts={drafts} now={now} />
          </GlassColumns>
        </div>
      </SectionFrame>
    </GlassPage>
  );
}
