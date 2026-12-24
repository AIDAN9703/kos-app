import { offerForEmail } from "@/features/marketing/domain/campaign-offer";
import { campaignLabel, type CampaignSender } from "@/features/marketing/domain/campaign-words";
import type {
  Campaign,
  CampaignAudience,
  CampaignBookings,
  CampaignTextResults,
  SocialPost,
} from "@/features/marketing/marketing.types";
import { GlassColumns, GlassHeader } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { localDate, TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { CampaignPosts } from "./CampaignPosts";
import { CampaignStatusBadge } from "./campaign-status";
import { CancelScheduleButton } from "./CancelScheduleButton";
import { DuplicateCampaignButton } from "./DuplicateCampaignButton";
import { EmailPreview } from "./EmailPreview";
import { FreshResults } from "./FreshResults";
import {
  DeliverabilityNotice,
  DeliverabilityPanel,
  DetailsPanel,
  OutcomeFigures,
  ScheduleFigures,
} from "./outcome-panels";
import { SentSms } from "./SentSms";
import { campaignTime, scheduleConfirmed, teamTime, unansweredNote } from "./screen-words";

/**
 * A campaign that's scheduled or sent. A sent one has its figures across the top, then its
 * deliverability and details beside the email; a scheduled one, when it goes and to how many.
 * Nothing in it can change: a sent one is duplicated to send again, and a schedule can be
 * cancelled until it goes. One the email service never answered for says to check there before
 * it's sent again.
 */
export function SentCampaign({
  campaign,
  audiences,
  sentBy,
  bookings,
  posts,
  mailingAddress,
  from,
  myFirstName,
  textResults,
  now,
}: {
  campaign: Campaign;
  audiences: CampaignAudience[];
  /** Who sent or scheduled it (the history log). */
  sentBy: CampaignSender | null;
  bookings: CampaignBookings | null;
  /** The social posts that are part of it, by day. */
  posts: SocialPost[];
  mailingAddress: string | null;
  from: string;
  myFirstName: string;
  /** What became of its texts; null with none. */
  textResults: CampaignTextResults | null;
  now: Date;
}) {
  const audience = audiences.find((a) => a.value === campaign.audience)?.label ?? campaign.audience;
  const sent = campaign.status === "SENT";
  const unanswered = unansweredNote(campaign);
  const { results } = campaign;
  const at = campaignTime(campaign);
  // In the words of the day it was sent or scheduled, as the email was made then.
  const offer = campaign.offer && offerForEmail(campaign.offer, sentBy?.at ?? now);
  return (
    <>
      <GlassHeader
        back="/admin/marketing/campaigns"
        title={campaignLabel(campaign)}
        meta={
          <>
            <CampaignStatusBadge status={campaign.status} />
            {at ? <span className="text-[13px]">{teamTime(at, now)}</span> : null}
          </>
        }
        actions={
          <>
            {scheduleConfirmed(campaign) ? <CancelScheduleButton campaignId={campaign.id} /> : null}
            <DuplicateCampaignButton campaignId={campaign.id} main={sent && !unanswered} />
          </>
        }
      />
      <div className="flex flex-col gap-5">
        {unanswered ? (
          <Notice tone="warning" title={sent ? "Not confirmed as sent" : "Schedule not confirmed"}>
            <p className="mt-1 text-sm">{unanswered}</p>
          </Notice>
        ) : null}
        {results ? <DeliverabilityNotice results={results} /> : null}
        {sent && !unanswered ? (
          <OutcomeFigures campaign={campaign} bookings={bookings} now={now} />
        ) : null}
        <GlassColumns
          split="7/5"
          sticky
          sideLabel="Email preview"
          side={
            <EmailPreview
              from={from}
              subject={campaign.subject}
              content={{ ...campaign, offer }}
              mailingAddress={mailingAddress}
              firstName={myFirstName}
            />
          }
        >
          {scheduleConfirmed(campaign) ? <ScheduleFigures campaign={campaign} now={now} /> : null}
          {results ? <DeliverabilityPanel results={results} /> : null}
          {textResults ? (
            <SentSms campaign={campaign} results={textResults} offer={offer} now={now} />
          ) : null}
          <DetailsPanel
            campaign={campaign}
            audience={audience}
            sentBy={sentBy}
            bookings={bookings}
            now={now}
          />
          <CampaignPosts
            posts={posts}
            campaign={{ id: campaign.id, label: campaignLabel(campaign) }}
            day={at && localDate(at, TEAM_TIMEZONE)}
            now={now}
          />
        </GlassColumns>
      </div>
      {sent ? <FreshResults campaignId={campaign.id} /> : null}
    </>
  );
}
