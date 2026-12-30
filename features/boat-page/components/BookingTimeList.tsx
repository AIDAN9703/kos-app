"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { clockLabel } from "@/features/availability/domain/slot";
import {
  parseBusyWindows,
  startTimesFor,
  type BusyWindow,
} from "@/features/trips/domain/booking-time";
import type { BoatBookingOptions, BookableRate } from "@/features/trips/my-trips.types";
import { addDays, atLocalMinutes, type LocalDate } from "@/shared/domain/local-time";
import { zoneLabel } from "@/shared/domain/zone";
import { cn } from "@/shared/lib/utils/general-utils";

const NO_WINDOWS: BusyWindow[] = [];

/**
 * The start times a guest can pick on a day for a length, on the boat's
 * clock (its region's zone, whatever the viewer's is). The boat's busy windows
 * come from the public availability route; the boat's own rules (operating
 * hours, notice, turnaround) come with the booking options, so every time
 * offered is one the server will take.
 */
export function useBoatTimeSlots({
  date,
  options,
  rate,
}: {
  /** Null until a day is picked: nothing is asked for, and there are no times. */
  date: LocalDate | null;
  options: BoatBookingOptions;
  rate: BookableRate;
}) {
  const span = (rate.days ?? 1) + 2;
  const busyQuery = useQuery({
    queryKey: ["boat-busy", options.boatId, date, span],
    staleTime: 30_000,
    // Without it the times still follow the boat's rules (below).
    retry: false,
    enabled: date !== null,
    queryFn: async () => {
      if (!date) return [];
      const from = atLocalMinutes(date, 0, options.timezone);
      const to = atLocalMinutes(addDays(date, span), 0, options.timezone);
      const res = await fetch(
        `/api/boats/${options.boatId}/availability?startDate=${from.toISOString()}&endDate=${to.toISOString()}`
      );
      if (!res.ok) throw new Error("availability fetch failed");
      return parseBusyWindows(await res.json());
    },
  });

  // Without live availability the times still follow the boat's rules; the
  // booking page checks the time again before anything is held.
  const windows = busyQuery.data ?? (busyQuery.isError ? NO_WINDOWS : null);
  const slots = useMemo(() => {
    if (!windows || !date) return [];
    return startTimesFor(date, options, rate, windows, new Date());
  }, [date, options, rate, windows]);

  return {
    slots,
    loading: busyQuery.isLoading,
    error: busyQuery.isError,
    /** The times are worked out: a start that isn't among them isn't open. */
    ready: date !== null && windows !== null,
  };
}

/** The start times free on a day for the picked length, in half hours, on the boat's clock. */
export function BookingTimeList({
  date,
  options,
  rate,
  selectedMinute,
  onSelect,
}: {
  date: LocalDate;
  options: BoatBookingOptions;
  rate: BookableRate;
  selectedMinute: number | null;
  onSelect: (minute: number) => void;
}) {
  const { slots, loading, error } = useBoatTimeSlots({ date, options, rate });
  // "EST", "Athens time": the boat's zone on that day, so a viewer elsewhere isn't misled.
  const zone = zoneLabel(atLocalMinutes(date, 12 * 60, options.timezone), options.timezone);

  return (
    <div className="w-full space-y-3">
      {error && (
        <p className="px-1 text-center text-caption text-warning">
          We couldn&apos;t load live availability. We&apos;ll check your time on the next step.
        </p>
      )}

      {loading ? (
        <div className="space-y-1.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-11 animate-pulse rounded-control bg-secondary" />
          ))}
        </div>
      ) : slots.length === 0 ? (
        <p className="px-1 py-2 text-center text-sm text-muted-foreground">
          No open times on this day. Try another one.
        </p>
      ) : (
        <>
          <p className="text-center text-xs text-muted-foreground">
            The boat&apos;s local time ({zone})
          </p>
          <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto overscroll-y-contain pr-1">
            {slots.map((slot, i) => {
              const isSelected = slot.minute === selectedMinute;
              return (
                <button
                  key={slot.minute}
                  type="button"
                  // The list takes over from the calendar, so the keyboard carries on here.
                  autoFocus={selectedMinute === null ? i === 0 : isSelected}
                  onClick={() => onSelect(slot.minute)}
                  aria-pressed={isSelected}
                  className={cn(
                    "h-11 w-full rounded-control text-center text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none",
                    isSelected
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-secondary-foreground hover:bg-secondary-hover"
                  )}
                >
                  {clockLabel(slot.minute)}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
