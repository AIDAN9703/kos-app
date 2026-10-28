"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DayPicker } from "react-day-picker";

import { cn } from "@/shared/lib/utils/general-utils";

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

/**
 * The date grid inside the pickers (DatePicker, DateTimePicker). Its look
 * comes from the theme, not react-day-picker's stylesheet: the picked day is
 * a gold circle, today has a hairline ring, the month arrows are round and
 * quiet. The rdp accent variables point at the theme too, for anything the
 * stylesheet still draws (the focus outline).
 */
function Calendar({ className, classNames, showOutsideDays = true, ...props }: CalendarProps) {
  const navButton =
    "absolute top-0 z-10 grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40";
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn(
        "p-3 [--rdp-accent-color:var(--primary)] [--rdp-accent-background-color:var(--primary-soft)]",
        className
      )}
      classNames={{
        // Relative, so the arrows sit on the caption row with either navLayout.
        months: "relative flex flex-col gap-4 sm:flex-row",
        month: "relative flex flex-col gap-3",
        month_caption: "flex h-8 items-center justify-center",
        caption_label: "text-sm font-semibold text-foreground",
        nav: "contents",
        button_previous: cn(navButton, "left-0"),
        button_next: cn(navButton, "right-0"),
        chevron: "size-4 fill-none",
        // A set width: inside an auto-width popover a full-width grid has
        // nothing to size against and grows without end.
        month_grid: "w-[15.75rem] border-collapse",
        weekdays: "grid w-full grid-cols-7",
        weekday: "p-1 text-center text-xs font-normal text-muted-foreground",
        week: "mt-1 grid w-full grid-cols-7",
        day: "relative grid place-items-center p-0 text-center text-sm focus-within:z-20",
        day_button:
          "grid size-8 place-items-center rounded-full font-normal text-foreground transition-colors outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none",
        // Day states: react-day-picker puts these on the day's cell, so they reach its button.
        selected:
          "[&>button]:bg-primary [&>button]:font-semibold [&>button]:text-primary-foreground [&>button]:hover:bg-primary",
        today: "[&>button]:ring-1 [&>button]:ring-inset [&>button]:ring-foreground/30",
        outside: "[&>button]:text-muted-foreground [&>button]:opacity-60",
        disabled: "[&>button]:text-muted-foreground [&>button]:opacity-40",
        range_start: "rounded-l-full bg-primary-soft",
        range_end: "rounded-r-full bg-primary-soft",
        range_middle: "bg-primary-soft [&>button]:bg-transparent [&>button]:text-foreground",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation, ...props }) => {
          const ChevronIcon = orientation === "left" ? ChevronLeft : ChevronRight;
          return <ChevronIcon {...props} className={cn("size-4", props.className)} />;
        },
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

export { Calendar };
