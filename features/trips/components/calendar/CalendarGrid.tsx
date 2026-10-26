"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { useToday } from "@/shared/lib/hooks/use-today";
import { cn } from "@/shared/lib/utils/general-utils";
import { chipsByDay, CHIP_TONE_CLASSES, type CalendarData, type DayChip } from "./calendar-model";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** Chips a day shows before "+N more". */
const VISIBLE = 3;

/** "Saturday, October 24" from a "yyyy-MM-dd" day, without a time zone. */
function dayHeading(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * One item on a day: its time on that day and its boat, then what it is
 * (the trip's reference and guest, the block's kind, the imported event).
 * Booked trips are gold-tinted, holds blue, blocks and imports quiet, and
 * anything clashing with an imported calendar red.
 */
function Chip({ chip }: { chip: DayChip }) {
  const className = cn(
    "block min-w-0 rounded-md px-1.5 py-1 leading-tight ring-1 ring-inset",
    CHIP_TONE_CLASSES[chip.tone],
    chip.href && "transition-[filter] hover:brightness-125"
  );
  const body = (
    <>
      <span className="flex min-w-0 items-baseline gap-1.5 text-[10px]">
        <span className="shrink-0 tabular-nums opacity-80">{chip.time}</span>
        <span className="truncate opacity-70">{chip.item.boatName}</span>
      </span>
      <span className="block truncate text-[11px] font-medium">{chip.item.label}</span>
    </>
  );
  return chip.href ? (
    <Link href={chip.href} title={chip.title} className={className}>
      {body}
    </Link>
  ) : (
    <span title={chip.title} className={className}>
      {body}
    </span>
  );
}

/**
 * Days as a calendar: weekday headings, then a cell per day with its items
 * as chips (each in its boat's local time), "+N more" for a busy day, and a
 * hover + that starts a trip on that day. The Calendar pill's month and the
 * desk's two weeks both draw with it.
 */
export function CalendarGrid({
  days,
  data,
  dim,
  fill = false,
  bodyClassName,
}: {
  /** yyyy-MM-dd, whole weeks, Sunday first. */
  days: string[];
  data: CalendarData;
  /** Days to fade (outside the month, or already past). */
  dim?: (day: string) => boolean;
  /** Stretch the rows to fill the height (scrolling when it runs out). */
  fill?: boolean;
  bodyClassName?: string;
}) {
  const today = useToday("yyyy-MM-dd");
  const byDay = useMemo(() => chipsByDay(data, days), [data, days]);

  return (
    <div className={cn("flex min-h-0 flex-col", fill && "flex-1")}>
      <div className="grid shrink-0 grid-cols-7 border-b border-glass-border">
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} className="px-3 py-2 text-xs font-medium text-muted-foreground">
            {weekday}
          </div>
        ))}
      </div>

      <div
        className={cn(
          "min-h-0 overflow-y-auto transition-opacity",
          fill && "flex-1",
          bodyClassName
        )}
      >
        <div
          className={cn(
            "grid grid-cols-7",
            fill ? "h-full auto-rows-[minmax(7.5rem,1fr)]" : "auto-rows-[minmax(7rem,auto)]"
          )}
        >
          {days.map((day, index) => {
            const list = byDay.get(day) ?? [];
            const faded = dim?.(day) ?? false;
            return (
              <div
                key={day}
                className={cn(
                  "group flex min-w-0 flex-col gap-1 border-glass-border p-1.5",
                  index % 7 !== 6 && "border-r",
                  index < days.length - 7 && "border-b",
                  faded && "bg-background/40"
                )}
              >
                <div className="flex items-center justify-between">
                  <Link
                    href={`/admin/trips/new?date=${day}`}
                    aria-label={`New trip on ${dayHeading(day)}`}
                    className="flex size-6 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-glass-strong hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <Plus className="size-3.5" />
                  </Link>
                  <span
                    className={cn(
                      "flex size-6 items-center justify-center rounded-full text-xs tabular-nums",
                      day === today
                        ? "bg-primary font-semibold text-primary-foreground"
                        : faded
                          ? "text-muted-foreground/50"
                          : "text-foreground"
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                </div>

                {/* Phones: a dot per item. Wider: chips, then "+N more". */}
                {list.length > 0 ? (
                  <div className="flex flex-wrap gap-1 px-1 sm:hidden">
                    {list.map((chip) => (
                      <span
                        key={chip.key}
                        aria-hidden
                        className={cn(
                          "size-1.5 rounded-full bg-current",
                          CHIP_TONE_CLASSES[chip.tone]
                        )}
                      />
                    ))}
                  </div>
                ) : null}
                <div className="hidden min-w-0 flex-col gap-1 sm:flex">
                  {list.slice(0, VISIBLE).map((chip) => (
                    <Chip key={chip.key} chip={chip} />
                  ))}
                  {list.length > VISIBLE ? (
                    <Popover>
                      <PopoverTrigger className="rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium text-muted-foreground transition-colors hover:bg-glass-inset hover:text-foreground">
                        +{list.length - VISIBLE} more
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-64 space-y-1 rounded-xl p-2">
                        <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">
                          {dayHeading(day)}
                        </p>
                        {list.map((chip) => (
                          <Chip key={chip.key} chip={chip} />
                        ))}
                      </PopoverContent>
                    </Popover>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
