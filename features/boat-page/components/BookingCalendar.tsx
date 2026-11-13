"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO, startOfMonth } from "date-fns";

import { parseDayStatuses } from "@/features/trips/domain/booking-time";
import type { BoatBookingOptions } from "@/features/trips/my-trips.types";
import { Calendar } from "@/shared/components/ui/calendar";
import { localDate, type LocalDate } from "@/shared/domain/local-time";

/** A partly booked day carries a dot under its number (its cell centres it). */
const PARTLY_BOOKED =
  "after:pointer-events-none after:absolute after:bottom-1 after:size-1 after:rounded-full after:bg-warning";

/**
 * The month calendar in the booking card (the site's Calendar, sized to fill
 * the card): days the boat is fully booked are off, and partly booked ones
 * carry a dot. The days are the boat's own, so "today" and the first day that
 * can be booked (after the boat's notice) are read on the boat's clock, not
 * the viewer's.
 */
export function BookingCalendar({
  options,
  selected,
  onSelect,
}: {
  options: Pick<BoatBookingOptions, "boatId" | "timezone" | "advanceNoticeHours">;
  selected: LocalDate | null;
  onSelect: (day: LocalDate) => void;
}) {
  const { boatId, timezone, advanceNoticeHours } = options;
  // The clock is read once, when the calendar opens.
  const [now] = useState(() => new Date());
  const today = parseISO(localDate(now, timezone));
  const notice = (advanceNoticeHours ?? 0) * 3_600_000;
  const earliest = parseISO(localDate(new Date(now.getTime() + notice), timezone));
  const [month, setMonth] = useState(startOfMonth(selected ? parseISO(selected) : earliest));

  const monthKey = format(month, "yyyy-MM");
  const {
    data: days,
    isFetching,
    isError,
  } = useQuery({
    queryKey: ["boat-calendar", boatId, monthKey],
    staleTime: 30_000,
    // Without it the calendar still works: the time is checked again before anything is held.
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/boats/${boatId}/calendar?month=${monthKey}`);
      if (!res.ok) throw new Error("calendar fetch failed");
      return parseDayStatuses(await res.json());
    },
  });
  const daysWith = (status: "busy" | "partial") =>
    [...(days ?? [])].filter(([, s]) => s === status).map(([day]) => parseISO(day));

  return (
    <div>
      <Calendar
        mode="single"
        required
        showOutsideDays={false}
        selected={selected ? parseISO(selected) : undefined}
        onSelect={(day: Date) => onSelect(format(day, "yyyy-MM-dd") as LocalDate)}
        month={month}
        onMonthChange={setMonth}
        today={today}
        startMonth={startOfMonth(earliest)}
        disabled={[{ before: earliest }, ...daysWith("busy")]}
        modifiers={{ partial: daysWith("partial") }}
        modifiersClassNames={{ partial: PARTLY_BOOKED }}
        // Fills the card, with days big enough for a thumb.
        className="p-0 [&_td>button]:size-10"
        classNames={{ month: "relative flex w-full flex-col gap-3", month_grid: "w-full" }}
      />
      <p className="flex items-center justify-center gap-4 pt-2 text-caption text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-warning" />
          Partly booked
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-muted-foreground/40" />
          Unavailable
        </span>
        {isFetching ? <span className="animate-pulse">Updating…</span> : null}
      </p>
      {isError ? (
        <p className="pt-1 text-center text-caption text-warning">
          We couldn&apos;t load live availability. We&apos;ll check your date before you pay.
        </p>
      ) : null}
    </div>
  );
}
