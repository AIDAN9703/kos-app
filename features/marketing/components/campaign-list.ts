import type { CampaignListItem } from "@/features/marketing/marketing.types";

/** Which campaigns the Campaigns list shows, and in what order. Pure. */

/** The pills beside All, as the address has them (?show=). */
export const CAMPAIGN_VIEWS = ["drafts", "scheduled", "sent"] as const;
export type CampaignView = (typeof CAMPAIGN_VIEWS)[number];

const VIEW_OF: Record<CampaignListItem["status"], CampaignView> = {
  DRAFT: "drafts",
  SCHEDULED: "scheduled",
  SENT: "sent",
};

/** What's next on top, then what's being worked on, then what went out. */
const ORDER: Record<CampaignListItem["status"], number> = { SCHEDULED: 0, DRAFT: 1, SENT: 2 };

const time = (at: Date | null) => at?.getTime() ?? 0;

/** A view's campaigns, or all of them: the soonest schedule, the last draft changed and the last one sent first. */
export function campaignsIn(
  campaigns: readonly CampaignListItem[],
  view: CampaignView | null
): CampaignListItem[] {
  return campaigns
    .filter((c) => view === null || VIEW_OF[c.status] === view)
    .sort((a, b) => {
      if (a.status !== b.status) return ORDER[a.status] - ORDER[b.status];
      if (a.status === "SCHEDULED") return time(a.scheduledAt) - time(b.scheduledAt);
      if (a.status === "SENT") return time(b.sentAt) - time(a.sentAt);
      return time(b.updatedAt) - time(a.updatedAt);
    });
}
