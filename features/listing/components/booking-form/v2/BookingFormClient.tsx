"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { CalendarDays, Clock, Users } from "lucide-react";

import { bookingHref, minutesToClock } from "@/features/trips/components/book/booking-time";
import type { BoatBookingOptions } from "@/features/trips/my-trips.types";
import { atLocalMinutes } from "@/shared/domain/local-time";
import { Button } from "@/shared/components/ui/button";
import { cn, formatTime12Hour } from "@/shared/lib/utils/general-utils";
import type { BookingPickerLayout } from "../shared/booking-picker-layout";
import { BookingCalendar } from "./BookingCalendar";
import { BookingTimeList } from "./BookingTimeList";
import {
  DisclosureRow,
  DurationPills,
  GuestStepper,
  InfoTooltip,
  PriceBreakdown,
  PriceHeader,
} from "./fields";
import { useBookingForm } from "./useBookingForm";

export type BookingVariant = "instant" | "request";

/** A JS date from the calendar (the viewer's midnight) as the boat's calendar day. */
function toLocalDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The boat's calendar day as a JS date the calendar can show as selected. */
function fromLocalDate(d: string): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day);
}

/**
 * The boat page's booking card: length, day, start time and guests, priced
 * all in (rule 4.1). Continue opens the booking page (/bookings/[boatId]/details)
 * with the picked time; that page signs the guest in, adds the add-ons and
 * either books instantly or sends the request. Nothing is held or charged
 * here.
 */
export function BookingFormClient({
  options,
  layout = "popover",
  bare = false,
}: {
  options: BoatBookingOptions;
  /** `inline` inside the mobile drawer, `popover` on desktop. */
  layout?: BookingPickerLayout;
  /** Drop the outer card chrome (the mobile drawer is already the card). */
  bare?: boolean;
}) {
  const router = useRouter();
  const form = useBookingForm({ options });
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const isInstant = options.instantBook;

  const continueToBook = () => {
    if (!form.trip) return;
    router.push(
      bookingHref(options.boatId, {
        startsAt: form.trip.startsAt,
        endsAt: form.trip.endsAt,
        guests: form.guests,
      })
    );
  };

  const dateLabel = form.date
    ? formatInTimeZone(
        atLocalMinutes(form.date, 12 * 60, options.timezone),
        options.timezone,
        "EEE, MMM d, yyyy"
      )
    : undefined;

  return (
    <div
      className={cn(
        "w-full",
        !bare && "rounded-2xl bg-card p-5 shadow-sm ring-1 ring-border sm:p-6"
      )}
    >
      <PriceHeader rate={form.rate} />

      <div className="space-y-5">
        {options.rates.length > 1 ? (
          <DurationPills rates={options.rates} value={form.rateId} onChange={form.setRateId} />
        ) : null}

        <div className="divide-y divide-border overflow-hidden rounded-xl ring-1 ring-border">
          <DisclosureRow
            icon={<CalendarDays className="size-5" />}
            label="Date"
            value={dateLabel}
            placeholder="Pick a date"
            open={dateOpen}
            onOpenChange={setDateOpen}
            layout={layout}
          >
            <BookingCalendar
              boatId={options.boatId}
              selected={form.date ? fromLocalDate(form.date) : null}
              onSelect={(d) => {
                form.setDate(toLocalDate(d));
                setDateOpen(false);
                setTimeOpen(true);
              }}
            />
          </DisclosureRow>

          <DisclosureRow
            icon={<Clock className="size-5" />}
            label="Start time"
            value={form.minute !== null ? formatTime12Hour(minutesToClock(form.minute)) : undefined}
            placeholder={form.date ? "Pick a start time" : "Pick a date first"}
            disabled={!form.date}
            open={timeOpen}
            onOpenChange={setTimeOpen}
            layout={layout}
          >
            {form.date ? (
              <BookingTimeList
                date={form.date}
                options={options}
                rate={form.rate}
                selectedMinute={form.minute}
                onSelect={(m) => {
                  form.setMinute(m);
                  setTimeOpen(false);
                }}
              />
            ) : null}
          </DisclosureRow>

          <GuestStepper
            icon={<Users className="size-5" />}
            value={form.guests}
            max={Math.max(1, options.capacity)}
            onChange={form.setGuests}
          />
        </div>

        {form.isComplete && form.rate ? (
          <PriceBreakdown rate={form.rate} cleaningFeeCents={options.cleaningFeeCents} />
        ) : null}

        <div className="pt-1">
          <Button
            type="button"
            disabled={!form.isComplete}
            onClick={continueToBook}
            className="h-12 w-full rounded-xl text-sm font-semibold"
          >
            {isInstant ? "Continue" : "Request to book"}
          </Button>
          <p className="mt-3 flex items-center justify-center gap-1 text-center text-xs text-muted-foreground">
            {isInstant ? "You won't be charged yet" : "No payment until the owner confirms"}
            <InfoTooltip label="About paying">
              {isInstant
                ? "Next you'll see the full price with any add-ons, and choose to pay the deposit or the full price. Your time is held while you pay."
                : "We check the date with the owner, then email you a link to pay. Nothing is charged before that."}
            </InfoTooltip>
          </p>
        </div>
      </div>
    </div>
  );
}
