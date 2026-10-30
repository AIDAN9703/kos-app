import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "@/features/inquiries/components/inquiry-presentation";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { cn } from "@/shared/lib/utils/general-utils";

const sameYear = (at: Date, now: Date) =>
  formatInTimeZone(at, TEAM_TIMEZONE, "yyyy") === formatInTimeZone(now, TEAM_TIMEZONE, "yyyy");

/**
 * "Wed, Oct 28", with the year when it isn't this one, in the team's zone
 * (the same on the server and in the browser).
 */
export function campaignDay(at: Date, now = new Date()): string {
  return formatInTimeZone(at, TEAM_TIMEZONE, sameYear(at, now) ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

/** "Wed, Oct 28, 9:00 AM ET": when a campaign went or goes out. */
export function campaignTime(at: Date, now = new Date()): string {
  const day = campaignDay(at, now);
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
  CANCELLED: { label: "Cancelled", className: QUIET },
};

export function CampaignStatusBadge({
  campaign,
}: {
  campaign: Pick<CampaignListItem, "status" | "scheduledAt">;
}) {
  const s = STYLES[effectiveStatus(campaign)];
  return <span className={cn(CHIP, s.className)}>{s.label}</span>;
}
