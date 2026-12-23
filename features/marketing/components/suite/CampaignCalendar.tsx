"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useNow } from "@/features/admin/hooks/useNow";
import type { MarketingCalendar } from "@/features/marketing/marketing.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { shiftMonth, teamToday, type LocalDate } from "@/shared/domain/local-time";
import { monthWords } from "@/shared/domain/when-words";
import { CalendarKey } from "./calendar-key";
import { DayDialog } from "./DayDialog";
import { MonthGrid } from "./MonthGrid";
import { MonthList } from "./MonthList";
import { PlanDayDialog, type PlannedDraft } from "./PlanDayDialog";
import { CALENDAR_PATH } from "./suite-words";

/**
 * Marketing's calendar: one month in one panel, laid out as the admin's own Calendar. A press on
 * a campaign opens it, and a press on a day opens a dialog with what's on it and New campaign.
 * On a phone the grid is small, and the month's list under it is the thing to read.
 */
export function CampaignCalendar({
  calendar,
  readAt,
}: {
  calendar: MarketingCalendar;
  /** When the page was read. */
  readAt: Date;
}) {
  // The clock's, not the page's: a calendar left open past midnight would start one for yesterday.
  const now = useNow(readAt);
  const today = teamToday(now);
  const { month } = calendar;
  const [open, setOpen] = useState<LocalDate | null>(null);
  const [planning, setPlanning] = useState<PlannedDraft | null>(null);
  // The browser's Back changes the month under an open day, whose campaigns would be another month's.
  const [shown, setShown] = useState(month);
  if (shown !== month) {
    setShown(month);
    setOpen(null);
  }

  return (
    <GlassPanel flush>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pt-5 pb-4">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="glass" size="pill">
            <Link href={CALENDAR_PATH} scroll={false}>
              Today
            </Link>
          </Button>
          <MonthLink month={shiftMonth(month, -1)} label="Previous month">
            <ChevronLeft />
          </MonthLink>
          <MonthLink month={shiftMonth(month, 1)} label="Next month">
            <ChevronRight />
          </MonthLink>
          <h2 className="ml-1 truncate text-[15px] font-semibold tracking-tight">
            {monthWords(month)}
          </h2>
        </div>
        <CalendarKey />
      </div>
      <MonthGrid calendar={calendar} now={now} today={today} onOpen={setOpen} />
      <div className="md:hidden">
        <MonthList calendar={calendar} now={now} today={today} />
      </div>
      {open !== null ? (
        <DayDialog
          calendar={calendar}
          day={open}
          today={today}
          now={now}
          onClose={() => setOpen(null)}
          onReschedule={({ id, label, day }) => {
            setOpen(null);
            setPlanning({ id, label, day });
          }}
        />
      ) : null}
      {planning ? (
        <PlanDayDialog draft={planning} now={now} onClose={() => setPlanning(null)} />
      ) : null}
    </GlassPanel>
  );
}

function MonthLink({
  month,
  label,
  children,
}: {
  month: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <Button asChild variant="glass" size="icon-round">
      <Link href={`${CALENDAR_PATH}?month=${month}`} scroll={false} aria-label={label}>
        {children}
      </Link>
    </Button>
  );
}
