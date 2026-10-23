"use client";

import { useTransition } from "react";
import { parseAsString, useQueryState } from "nuqs";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { monthGridDays, monthTitle, shiftMonth } from "./calendar-days";
import type { CalendarData } from "./calendar-model";
import { CalendarGrid } from "./CalendarGrid";
import { CalendarLegend } from "./CalendarLegend";

/**
 * A month of the admin calendar: every trip, hold, block and imported event
 * as a chip on its boat's local day. The server loads the month on screen
 * (?month=); the arrows change it in the URL, and the grid dims while the
 * next one loads.
 */
export function MonthCalendarView({ month, data }: { month: string; data: CalendarData }) {
  const [loading, startTransition] = useTransition();
  const [, setMonth] = useQueryState(
    "month",
    parseAsString.withOptions({ shallow: false, startTransition })
  );

  return (
    <div className="glass-panel flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-glass-border px-5 py-3">
        <h2 className="text-sm font-semibold tracking-tight text-foreground">
          {monthTitle(month)}
        </h2>
        <div className="flex items-center gap-4">
          <CalendarLegend />
          <div className="flex items-center gap-2">
            <Button
              variant="glass"
              size="sm"
              className="size-9 p-0"
              aria-label="Previous month"
              onClick={() => void setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="glass"
              size="sm"
              className="h-9 px-4"
              onClick={() => void setMonth(null)}
            >
              Today
            </Button>
            <Button
              variant="glass"
              size="sm"
              className="size-9 p-0"
              aria-label="Next month"
              onClick={() => void setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>

      <CalendarGrid
        days={monthGridDays(month)}
        data={data}
        dim={(day) => !day.startsWith(month)}
        fill
        bodyClassName={cn(loading && "opacity-50")}
      />
    </div>
  );
}
