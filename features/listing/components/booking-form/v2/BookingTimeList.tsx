"use client";

import type { BoatBookingOptions, BookableRate } from "@/features/trips/my-trips.types";
import type { LocalDate } from "@/shared/domain/local-time";
import { cn, formatTime12Hour } from "@/shared/lib/utils/general-utils";
import { minutesToClock } from "@/features/trips/components/book/booking-time";
import { useBoatTimeSlots } from "./useBoatTimeSlots";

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
  rate: BookableRate | null;
  selectedMinute: number | null;
  onSelect: (minute: number) => void;
}) {
  const { slots, loading, error } = useBoatTimeSlots({ date, options, rate });

  return (
    <div className="w-full space-y-3">
      {error && (
        <p className="px-1 text-center text-xs text-warning">
          We couldn&apos;t load live availability. We&apos;ll check your time on the next step.
        </p>
      )}

      {loading ? (
        <div className="space-y-1.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-11 animate-pulse rounded-xl bg-muted/60" />
          ))}
        </div>
      ) : slots.length === 0 ? (
        <p className="px-1 py-2 text-center text-sm text-muted-foreground">
          No open times on this day. Try another one.
        </p>
      ) : (
        <>
          <div className="flex items-center gap-2 px-1">
            <span className="h-px flex-1 bg-border" />
            <span className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">
              Local time
            </span>
            <span className="h-px flex-1 bg-border" />
          </div>
          <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto overscroll-y-contain pr-1 [-webkit-overflow-scrolling:touch]">
            {slots.map((slot) => {
              const isSelected = slot.minute === selectedMinute;
              return (
                <button
                  key={slot.minute}
                  type="button"
                  onClick={() => onSelect(slot.minute)}
                  className={cn(
                    "h-11 w-full rounded-xl text-center text-sm font-semibold transition-colors",
                    isSelected
                      ? "bg-primary text-white"
                      : "bg-slate-100 text-foreground hover:bg-slate-200/70"
                  )}
                >
                  {formatTime12Hour(minutesToClock(slot.minute))}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
