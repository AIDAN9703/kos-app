import { Badge, type BadgeTone } from "@/shared/components/ui/badge";
import type { CampaignListItem } from "@/features/marketing/marketing.types";

/**
 * A campaign's status as a tag, in the Marketing area's one chip style: the
 * shared `Badge`, toned the way a blog post's status is (BlogStatusChip), so
 * the two read alike. Sent is green as Published, Scheduled blue, a draft
 * neutral. The status is the stored one: the hourly job moves a schedule to
 * Sent once the email service says it went, never the clock on its own. A
 * draft the email service took and sent to nobody says so, in amber.
 */
const CAMPAIGN_STATUS: Record<CampaignListItem["status"], { label: string; tone: BadgeTone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  SCHEDULED: { label: "Scheduled", tone: "info" },
  SENT: { label: "Sent", tone: "success" },
};

export function CampaignStatusBadge({
  status,
  failed = false,
}: {
  status: CampaignListItem["status"];
  /** A draft whose last send reached nobody (`failedSend`). */
  failed?: boolean;
}) {
  if (failed) return <Badge tone="warning">Not sent</Badge>;
  const s = CAMPAIGN_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
