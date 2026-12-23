import type { BlogStatus } from "@/features/blog/blog.types";
import { Badge, type BadgeTone } from "@/shared/components/ui/badge";

/**
 * A post's status as a tag, in the Marketing area's one chip style: the
 * shared `Badge`, toned the way a campaign's status is (CampaignStatusBadge),
 * so the two read alike. Published is green as Sent, Scheduled blue, a draft
 * and an archived post neutral.
 */
const STATUS_CHIP: Record<BlogStatus, { label: string; tone: BadgeTone }> = {
  PUBLISHED: { label: "Published", tone: "success" },
  SCHEDULED: { label: "Scheduled", tone: "info" },
  DRAFT: { label: "Draft", tone: "neutral" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
};

export function BlogStatusChip({ status }: { status: BlogStatus }) {
  const chip = STATUS_CHIP[status];
  return <Badge tone={chip.tone}>{chip.label}</Badge>;
}
