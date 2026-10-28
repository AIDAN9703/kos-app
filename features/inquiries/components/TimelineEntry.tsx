import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import { AutoChip, timelineActor } from "@/features/jobs/components/AutoChip";
import type { MessageStatus } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The pieces every timeline draws the same (the lead's and person's
 * activity rail, the trip's timeline), so they can't drift: the day label,
 * the rail, and one entry with its marker. Two tiers: milestones get the big
 * ring, routine lines the small one. Rings, not fills, so a marker never
 * reads as a button. Families: milestones ink, money green, messages blue,
 * people a softer ink, problems red, edits quiet. Never gold: gold is the
 * page's main button.
 */

export type MarkerTone = "milestone" | "money" | "comms" | "people" | "problem" | "quiet";

const TONES: Record<MarkerTone, string> = {
  milestone: "border-foreground/50 text-foreground",
  money: "border-success/70 text-success",
  comms: "border-info/60 text-info",
  people: "border-foreground/30 text-foreground/80",
  problem: "border-destructive/70 text-destructive",
  quiet: "border-border text-muted-foreground",
};

const MESSAGE_STATUS: Record<MessageStatus, string> = {
  SENDING: "Sending",
  SENT: "Sent",
  SKIPPED: "Not sent",
  FAILED: "Failed",
};

/** "Today", "Yesterday", "Tue, Oct 27" with a hairline after it. `sticky` keeps it on top while its day scrolls. */
export function TimelineDay({ label, sticky = false }: { label: string; sticky?: boolean }) {
  return (
    <div
      className={cn(
        "mb-3 flex items-center gap-3 py-1",
        sticky && "sticky top-0 z-20 -mx-1.5 bg-glass-surface px-1.5"
      )}
    >
      <h3
        className={cn(
          "text-[13px] font-semibold",
          label === "Today" ? "text-foreground" : "text-muted-foreground"
        )}
      >
        {label}
      </h3>
      <span className="h-px flex-1 bg-border/70" aria-hidden />
    </div>
  );
}

/** A day's entries on the rail that joins their markers. */
export function TimelineEntries({ children }: { children: ReactNode }) {
  return (
    <div className="relative">
      <div
        className="absolute bottom-0 left-[15px] top-0 w-px bg-gradient-to-b from-transparent via-muted-foreground/30 to-transparent"
        aria-hidden
      />
      <ol className="space-y-4">{children}</ol>
    </div>
  );
}

/** One event or message: its marker, what happened, when and by whom, and its words. */
export function TimelineEntry({
  item,
  icon: Icon,
  tone,
  major = false,
  summary,
  time,
  timeTitle,
}: {
  item: TimelineItem;
  icon: LucideIcon;
  tone: MarkerTone;
  major?: boolean;
  /** What happened; the item's summary unless the caller dresses it up. */
  summary?: ReactNode;
  /** "4:10 PM", in the zone the timeline reads in. */
  time: string;
  timeTitle?: string;
}) {
  const actor = timelineActor(item);
  return (
    <li className="relative flex gap-3 py-1">
      <div className="flex w-8 shrink-0 justify-center">
        <span
          className={cn(
            "relative z-10 flex shrink-0 items-center justify-center rounded-full bg-glass-surface ring-4 ring-glass-surface",
            major ? "size-8 border-2" : "mt-0.5 size-6 border",
            TONES[tone]
          )}
        >
          <Icon className={major ? "size-3.5" : "size-3"} />
        </span>
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        <p
          className={cn(
            "break-words text-sm leading-snug text-foreground",
            major ? "font-semibold" : "font-medium"
          )}
        >
          <AutoChip item={item} />
          {summary ?? item.summary}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
          <span className="tabular-nums" title={timeTitle}>
            {time}
          </span>
          {actor ? (
            <>
              <span aria-hidden>·</span>
              <span className="truncate font-medium text-foreground/70">{actor}</span>
            </>
          ) : null}
          {item.messageStatus ? (
            <span
              className={cn(
                "rounded-full px-2 py-px text-xs font-medium",
                item.messageStatus === "FAILED"
                  ? "bg-destructive-soft text-destructive"
                  : "bg-muted text-muted-foreground"
              )}
            >
              {MESSAGE_STATUS[item.messageStatus]}
            </span>
          ) : null}
        </p>
        {item.content ? (
          <div className="mt-2 rounded-xl bg-glass-inset px-3.5 py-2.5">
            <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/90">
              {item.content}
            </p>
          </div>
        ) : null}
      </div>
    </li>
  );
}
