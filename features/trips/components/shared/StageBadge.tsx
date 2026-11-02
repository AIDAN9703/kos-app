import type { TripStage } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import { STAGE_LABELS } from "../../trip-presentation";

/**
 * Each stage in its own tone, from the theme's semantic colors, so the chip
 * reads in the admin theme and on the guest's pages alike: Requested waits on
 * staff (amber), Quoted on the guest (blue), Reserved is booked (ink, never
 * the primary color: that is gold in the admin theme, and chips are never
 * gold), Confirmed is ready (green), Cancelled is red, and the finished ones
 * are quieter neutrals.
 */
const STAGE_TONES: Record<TripStage, string> = {
  REQUESTED: "bg-warning/15 text-warning ring-warning/30",
  QUOTED: "bg-info/15 text-info ring-info/30",
  RESERVED: "bg-foreground/10 text-foreground ring-foreground/20",
  CONFIRMED: "bg-success/15 text-success ring-success/30",
  COMPLETED: "bg-muted text-foreground ring-border",
  LOST: "bg-muted text-muted-foreground ring-border",
  CANCELLED: "bg-destructive/15 text-destructive ring-destructive/30",
};

/** A trip's stage as a small chip. */
export function StageBadge({ stage, className }: { stage: TripStage; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        STAGE_TONES[stage],
        className
      )}
    >
      {STAGE_LABELS[stage]}
    </span>
  );
}

/**
 * A Trips row washed in its stage's tone: the chip's color family, about 10%
 * at rest and 16% on hover or while something in the row has focus, so the
 * list and the trip page agree. Reserved's white wash is a little lighter
 * (white reads stronger on the dark theme); Completed and Lost share the
 * grey of their chips. Rows that use it lift their muted words (see
 * TripsList) so they keep 4.5:1 on every wash.
 */
export const STAGE_ROW_TONES: Record<TripStage, string> = {
  REQUESTED: "bg-warning/10 hover:bg-warning/16 focus-within:bg-warning/16",
  QUOTED: "bg-info/10 hover:bg-info/16 focus-within:bg-info/16",
  RESERVED: "bg-foreground/8 hover:bg-foreground/12 focus-within:bg-foreground/12",
  CONFIRMED: "bg-success/10 hover:bg-success/16 focus-within:bg-success/16",
  COMPLETED: "bg-muted-foreground/10 hover:bg-muted-foreground/16 focus-within:bg-muted-foreground/16",
  LOST: "bg-muted-foreground/10 hover:bg-muted-foreground/16 focus-within:bg-muted-foreground/16",
  CANCELLED: "bg-destructive/10 hover:bg-destructive/16 focus-within:bg-destructive/16",
};
