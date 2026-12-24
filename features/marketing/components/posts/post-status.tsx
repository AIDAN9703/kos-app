import { POST_STATUS_LABEL, type PostStatus } from "@/features/marketing/domain/social-posts";
import { Badge, type BadgeTone } from "@/shared/components/ui/badge";

/** A social post's status as a tag, in the tones a campaign's has (CampaignStatusBadge). */
const POST_STATUS_TONE: Record<PostStatus, BadgeTone> = {
  PLANNED: "info",
  SCHEDULED: "info",
  NEEDS_APPROVAL: "warning",
  UNKNOWN: "warning",
  OVERDUE: "warning",
  PUBLISHED: "success",
};

export function PostStatusBadge({ status }: { status: PostStatus }) {
  return <Badge tone={POST_STATUS_TONE[status]}>{POST_STATUS_LABEL[status]}</Badge>;
}
