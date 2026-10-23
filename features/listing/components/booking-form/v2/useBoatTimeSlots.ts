"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import {
  parseBusyWindows,
  startTimesFor,
  type BusyWindow,
} from "@/features/trips/components/book/booking-time";
import type { BoatBookingOptions, BookableRate } from "@/features/trips/my-trips.types";
import { addDays, atLocalMinutes, type LocalDate } from "@/shared/domain/local-time";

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
  date: LocalDate | null;
  options: BoatBookingOptions;
  rate: BookableRate | null;
}) {
  const span = (rate?.days ?? 1) + 2;
  const busyQuery = useQuery({
    queryKey: ["boat-busy", options.boatId, date, span],
    enabled: date !== null,
    staleTime: 30_000,
    queryFn: async () => {
      const from = atLocalMinutes(date as LocalDate, 0, options.timezone);
      const to = atLocalMinutes(addDays(date as LocalDate, span), 0, options.timezone);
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
    if (!date || !rate || !windows) return [];
    return startTimesFor(date, options, rate, windows, new Date());
  }, [date, options, rate, windows]);

  return { slots, loading: busyQuery.isLoading, error: busyQuery.isError };
}
