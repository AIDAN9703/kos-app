import { formatInTimeZone } from "date-fns-tz";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { cn } from "@/shared/lib/utils/general-utils";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { dayWords } from "@/shared/domain/when-words";

/**
 * "Wed, Oct 28", with the year when it isn't this one, in the team's zone
 * (the same on the server and in the browser).
 */
export function campaignDay(at: Date, now = new Date()): string {
  return dayWords(at, TEAM_TIMEZONE, now);
}

/** "Wed, Oct 28, 9:00 AM ET": when a campaign went or goes out. */
export function campaignTime(at: Date): string {
  const day = campaignDay(at);
  return `${day}, ${formatInTimeZone(at, TEAM_TIMEZONE, "h:mm a")} ET`;
}

/** A scheduled campaign whose time has passed has gone out. */
export function effectiveStatus(
  c: Pick<CampaignListItem, "status" | "scheduledAt">
): CampaignListItem["status"] {
  return c.status === "SCHEDULED" && c.scheduledAt && c.scheduledAt.getTime() <= Date.now()
    ? "SENT"
    : c.status;
}

/** The neutral glass chip ContactsTable uses: theme tokens only, never a palette colour. */
const CHIP =
  "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset ring-glass-border";
const ACTIVE = "bg-glass-inset text-foreground/85";
const QUIET = "text-muted-foreground";

const STYLES: Record<CampaignListItem["status"], { label: string; className: string }> = {
  DRAFT: { label: "Draft", className: QUIET },
  SCHEDULED: { label: "Scheduled", className: ACTIVE },
  SENT: { label: "Sent", className: ACTIVE },
};

export function CampaignStatusBadge({
  campaign,
}: {
  campaign: Pick<CampaignListItem, "status" | "scheduledAt">;
}) {
  const s = STYLES[effectiveStatus(campaign)];
  return <span className={cn(CHIP, s.className)}>{s.label}</span>;
}
