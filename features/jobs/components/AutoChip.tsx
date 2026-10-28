import type { TimelineItem } from "@/features/history/queries/events.reads";
import {
  TIMELINE_CHIP_LABELS,
  timelineActorName,
  timelineChip,
  type TimelineChip,
} from "@/features/jobs/domain/auto-chip";
import { cn } from "@/shared/lib/utils/general-utils";

/** Auto violet and Owner pink, as Needs you's System and Owner chips. */
const CHIP_COLORS: Record<TimelineChip, string> = {
  AUTO: "bg-violet-400/15 text-violet-300 ring-violet-400/30",
  OWNER: "bg-pink-400/15 text-pink-300 ring-pink-400/30",
};

/** The Auto or Owner chip at the start of a timeline line (PORTALS 9.3, 10.2); nothing for staff. */
export function AutoChip({ item }: { item: TimelineItem }) {
  const chip = timelineChip(item);
  if (!chip) return null;
  return (
    <span
      className={cn(
        "mr-1.5 inline-flex h-5 translate-y-[-1px] items-center rounded-full px-2 align-middle text-xs font-semibold ring-1 ring-inset",
        CHIP_COLORS[chip]
      )}
    >
      {TIMELINE_CHIP_LABELS[chip]}
    </span>
  );
}

/** The name beside the time: "Automatic" and "System" go, since the Auto chip says it. */
export function timelineActor(item: TimelineItem): string | null {
  return timelineActorName(item, timelineChip(item));
}
