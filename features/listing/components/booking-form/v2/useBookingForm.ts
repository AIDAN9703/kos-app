"use client";

import { useMemo, useState } from "react";

import { rateEndsAt } from "@/features/trips/components/book/booking-time";
import type { BoatBookingOptions, BookableRate } from "@/features/trips/my-trips.types";
import { atLocalMinutes, type LocalDate } from "@/shared/domain/local-time";

/**
 * The boat page's booking form state, kept small: the length (a rate), the
 * day on the boat's calendar, the start minute on its clock and the guests.
 * The trip's start and end are derived from them in the boat's zone, so a
 * viewer in another zone books the boat's local time.
 */
export function useBookingForm({ options }: { options: BoatBookingOptions }) {
  const [rateId, setRateId] = useState<string>(options.rates[0]?.rateId ?? "");
  const [date, setDate] = useState<LocalDate | null>(null);
  const [minute, setMinute] = useState<number | null>(null);
  const [guests, setGuests] = useState(1);

  const rate = useMemo<BookableRate | null>(
    () => options.rates.find((r) => r.rateId === rateId) ?? null,
    [options.rates, rateId]
  );

  const trip = useMemo(() => {
    if (!rate || !date || minute === null) return null;
    const startsAt = atLocalMinutes(date, minute, options.timezone);
    return { startsAt, endsAt: rateEndsAt(startsAt, rate, options.timezone) };
  }, [rate, date, minute, options.timezone]);

  return {
    rate,
    rateId,
    setRateId: (id: string) => {
      setRateId(id);
      // A start that fit one length may not fit another.
      setMinute(null);
    },
    date,
    setDate: (d: LocalDate) => {
      setDate(d);
      setMinute(null);
    },
    minute,
    setMinute,
    guests,
    setGuests,
    trip,
    isComplete: trip !== null && guests >= 1,
  };
}
