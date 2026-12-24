import type { PostStatus } from "@/features/marketing/domain/social-posts";
import { Badge, type BadgeTone } from "@/shared/components/ui/badge";

/** A social post's status as a tag, in the tones a campaign's has (CampaignStatusBadge). */
const POST_STATUS: Record<PostStatus, { label: string; tone: BadgeTone }> = {
  PLANNED: { label: "Planned", tone: "info" },
  OVERDUE: { label: "Overdue", tone: "warning" },
  PUBLISHED: { label: "Published", tone: "success" },
};

export function PostStatusBadge({ status }: { status: PostStatus }) {
  const { label, tone } = POST_STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}
