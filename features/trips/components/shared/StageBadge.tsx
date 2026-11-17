import type { TripStage } from "@/shared/domain/values";
import { Badge, type BadgeTone } from "@/shared/components/ui/badge";
import { STAGE_LABELS } from "../../trip-presentation";

/**
 * Each stage in its own tone, from the theme's semantic colors, so the tag
 * reads in the admin theme and on the guest's pages alike: Requested waits on
 * staff (warning), Quoted on the guest (info), a booked trip is green
 * (success: Reserved is paid for, Confirmed is ready; the tag's word and the
 * Next step tell them apart), Cancelled is red, and the finished ones are
 * neutral. Never gold.
 */
const STAGE_TONES: Record<TripStage, BadgeTone> = {
  REQUESTED: "warning",
  QUOTED: "info",
  RESERVED: "success",
  CONFIRMED: "success",
  COMPLETED: "neutral",
  LOST: "neutral",
  CANCELLED: "destructive",
};

/** A trip's stage as a small tag. className is for layout only. */
export function StageBadge({ stage, className }: { stage: TripStage; className?: string }) {
  return (
    <Badge tone={STAGE_TONES[stage]} className={className}>
      {STAGE_LABELS[stage]}
    </Badge>
  );
}

/**
 * A Trips row washed in its stage's tone: the chip's color family, about 10%
 * at rest and 16% on hover or while something in the row has focus, so the
 * list and the trip page agree. Reserved and Confirmed share the green of
 * a booked trip; Completed and Lost share the grey of their chips. Rows that use it lift their muted words (see
 * TripsList) so they keep 4.5:1 on every wash.
 */
export const STAGE_ROW_TONES: Record<TripStage, string> = {
  REQUESTED: "bg-warning/10 hover:bg-warning/16 focus-within:bg-warning/16",
  QUOTED: "bg-info/10 hover:bg-info/16 focus-within:bg-info/16",
  RESERVED: "bg-success/10 hover:bg-success/16 focus-within:bg-success/16",
  CONFIRMED: "bg-success/10 hover:bg-success/16 focus-within:bg-success/16",
  COMPLETED:
    "bg-muted-foreground/10 hover:bg-muted-foreground/16 focus-within:bg-muted-foreground/16",
  LOST: "bg-muted-foreground/10 hover:bg-muted-foreground/16 focus-within:bg-muted-foreground/16",
  CANCELLED: "bg-destructive/10 hover:bg-destructive/16 focus-within:bg-destructive/16",
};
