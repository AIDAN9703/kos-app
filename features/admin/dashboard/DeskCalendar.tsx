"use client";

import Link from "next/link";
import type { CalendarData } from "@/features/trips/components/calendar/calendar-model";
import { CalendarGrid } from "@/features/trips/components/calendar/CalendarGrid";
import { CalendarLegend } from "@/features/trips/components/calendar/CalendarLegend";
import { buttonVariants } from "@/shared/components/ui/button";
import { useToday } from "@/shared/lib/hooks/use-today";
import { cn } from "@/shared/lib/utils/general-utils";
import { Panel } from "./Panel";

/**
 * This week and next as a calendar: every trip, hold, block and imported
 * event on its boat's day, with past days faded. Anything clashing with an
 * imported calendar is red. "All trips" opens the trips board. The board's
 * month calendar (/admin/trips?view=calendar) isn't mounted on the admin
 * trips page yet; once it is, this link becomes "Open calendar" there.
 */
export function DeskCalendar({ days, data }: { days: string[]; data: CalendarData }) {
  const today = useToday("yyyy-MM-dd");

  return (
    <Panel
      title="This week and next"
      actions={
        <>
          <CalendarLegend />
          <Link
            href="/admin/trips"
            className={cn(buttonVariants({ variant: "glass", size: "sm" }), "h-8 px-3.5 text-xs")}
          >
            All trips
          </Link>
        </>
      }
    >
      <CalendarGrid days={days} data={data} dim={(day) => Boolean(today) && day < today} />
    </Panel>
  );
}
