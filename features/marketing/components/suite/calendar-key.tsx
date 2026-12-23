import type { CampaignStatus } from "@/features/marketing/marketing.types";
import { cn } from "@/shared/lib/utils/general-utils";

/** The fill of a campaign's edge or dot, in the color of its status tag (CampaignStatusBadge). */
export const STATUS_FILL: Record<CampaignStatus, string> = {
  DRAFT: "bg-muted-foreground",
  SCHEDULED: "bg-info",
  SENT: "bg-success",
};

/** A campaign's block in the grid, as the admin's Calendar has its trips: a draft dashed as a hold is. */
export const STATUS_BLOCK: Record<CampaignStatus, string> = {
  DRAFT: "border border-dashed border-muted-foreground/70 bg-glass-inset",
  SCHEDULED: "bg-info/20 ring-1 ring-inset ring-info/50",
  SENT: "bg-success/12 ring-1 ring-inset ring-success/40",
};

const STATUSES: { status: CampaignStatus; label: string }[] = [
  { status: "DRAFT", label: "Draft" },
  { status: "SCHEDULED", label: "Scheduled" },
  { status: "SENT", label: "Sent" },
];

/** The same block under the pointer: a step more of its own color. */
export const STATUS_BLOCK_HOVER: Record<CampaignStatus, string> = {
  DRAFT: "hover:bg-glass-hover",
  SCHEDULED: "hover:bg-info/30",
  SENT: "hover:bg-success/20",
};

/** What the calendar's marks mean: blocks and strips, and on a phone dots. */
export function CalendarKey() {
  return (
    <ul
      aria-label="Legend"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-muted-foreground"
    >
      {STATUSES.map(({ status, label }) => (
        <li key={status} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className={cn("h-3.5 w-5 rounded-md max-md:hidden", STATUS_BLOCK[status])}
          />
          <span aria-hidden className={cn("size-2 rounded-full md:hidden", STATUS_FILL[status])} />
          {label}
        </li>
      ))}
      <li className="flex items-center gap-1.5 max-md:hidden">
        <span aria-hidden className="h-0.75 w-5 rounded-full bg-primary/60" />
        Offer
      </li>
    </ul>
  );
}
