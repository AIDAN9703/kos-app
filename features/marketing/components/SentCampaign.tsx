import { offerForEmail } from "@/features/marketing/domain/campaign-offer";
import { campaignLabel, type CampaignSender } from "@/features/marketing/domain/campaign-words";
import type {
  Campaign,
  CampaignAudience,
  CampaignBookings,
} from "@/features/marketing/marketing.types";
import { GlassColumns, GlassHeader } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { CampaignStatusBadge } from "./campaign-status";
import { CancelScheduleButton } from "./CancelScheduleButton";
import { DuplicateCampaignButton } from "./DuplicateCampaignButton";
import { EmailPreview } from "./EmailPreview";
import { FreshResults } from "./FreshResults";
import { HealthPanel, OutcomePanel } from "./outcome-panels";
import { scheduleConfirmed, unansweredNote, wentLine } from "./screen-words";

/**
 * A campaign that's scheduled or sent: what came of it in one large sentence, the numbers under
 * it, whether it did KOS's email any harm, and the email itself. Nothing in it can change: a sent
 * one is copied to send again, and a schedule can be cancelled until it goes. One the email
 * service never answered for says to check there before it's sent again.
 */
export function SentCampaign({
  campaign,
  audiences,
  sentBy,
  bookings,
  mailingAddress,
  from,
  myFirstName,
  now,
}: {
  campaign: Campaign;
  audiences: CampaignAudience[];
  /** Who sent or scheduled it (the history log). */
  sentBy: CampaignSender | null;
  bookings: CampaignBookings | null;
  mailingAddress: string | null;
  from: string;
  myFirstName: string;
  now: Date;
}) {
  const list = audiences.find((a) => a.value === campaign.audience)?.label ?? campaign.audience;
  const sent = campaign.status === "SENT";
  const unanswered = unansweredNote(campaign);
  return (
    <>
      <GlassHeader
        back="/admin/marketing/campaigns"
        title={campaignLabel(campaign)}
        meta={
          <>
            <CampaignStatusBadge status={campaign.status} />
            <span className="min-w-0 text-meta text-foreground">
              {wentLine(campaign, list, sentBy, now)}
            </span>
          </>
        }
        actions={
          <>
            {scheduleConfirmed(campaign) ? <CancelScheduleButton campaignId={campaign.id} /> : null}
            <DuplicateCampaignButton campaignId={campaign.id} again={sent && !unanswered} />
          </>
        }
      />
      <GlassColumns
        split="7/5"
        sticky
        sideLabel="The email"
        side={
          <EmailPreview
            from={from}
            subject={campaign.subject}
            content={{
              ...campaign,
              // In the words of the day it was sent or scheduled, as the email was made then.
              offer: campaign.offer && offerForEmail(campaign.offer, sentBy?.at ?? now),
            }}
            mailingAddress={mailingAddress}
            firstName={myFirstName}
          />
        }
      >
        {unanswered ? <Notice tone="warning">{unanswered}</Notice> : null}
        <OutcomePanel campaign={campaign} bookings={bookings} now={now} />
        {sent && !unanswered ? <HealthPanel campaign={campaign} /> : null}
      </GlassColumns>
      {sent ? <FreshResults campaignId={campaign.id} /> : null}
    </>
  );
}
