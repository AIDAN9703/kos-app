"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { clockLabel, dateLabel } from "@/features/availability/domain/slot";
import { bookingHref, rateEndsAt } from "@/features/trips/domain/booking-time";
import type { BoatBookingOptions } from "@/features/trips/my-trips.types";
import { atLocalMinutes, type LocalDate } from "@/shared/domain/local-time";
import { zoneLabel } from "@/shared/domain/zone";
import { Button } from "@/shared/components/ui/button";
import { ChoiceChips } from "@/shared/components/ui/choice-chips";
import { Popover, PopoverAnchor, PopoverContent } from "@/shared/components/ui/popover";
import { PriceLines } from "@/shared/components/ui/price-lines";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import { BookingCalendar } from "./BookingCalendar";
import { BookingTimeList, useBoatTimeSlots } from "./BookingTimeList";
import { GuestsRow, PickerCell, PriceHeader, rateLines } from "./booking-fields";

/**
 * What the guest has picked so far: a length, a day, a start minute and the
 * guests. The card keeps its own; the phone's bar keeps one above its drawer,
 * so closing the drawer doesn't lose the picks. Changing the length keeps the
 * rest: the day, the guests and the start time.
 */
export function useBooking(options: BoatBookingOptions) {
  const [rateId, setRateId] = useState(options.rates[0]?.rateId ?? "");
  const [date, setDate] = useState<LocalDate | null>(null);
  const [minute, setMinute] = useState<number | null>(null);
  const [guests, setGuests] = useState(1);
  return { rateId, setRateId, date, setDate, minute, setMinute, guests, setGuests };
}

/**
 * The boat page's booking card: a length, a day, a start time and the
 * guests, with the price before the service fee (rule 4.1). Day and time are the boat's own (its
 * region's clock), whatever zone the viewer is in, and the picked time names
 * it ("10:00 AM EST"). The button opens the
 * booking page (/bookings/[boatId]/details) with the picked time; that page
 * signs the guest in, offers the add-ons and either books instantly or sends
 * the request. Nothing is held or charged here.
 */
export function BookingCard({
  options,
  booking,
  inDrawer = false,
}: {
  options: BoatBookingOptions;
  /** The picks, when something above the card holds them (useBooking). */
  booking?: ReturnType<typeof useBooking>;
  /** In the phone's drawer: no card around it, and a picker opens between the fields, not in a popover. */
  inDrawer?: boolean;
}) {
  const own = useBooking(options);
  const { rateId, setRateId, date, setDate, minute, setMinute, guests, setGuests } = booking ?? own;
  const router = useRouter();
  const [leaving, startLeaving] = useTransition();
  const lengthName = useId();
  /** Which picker is up (or was last, so it doesn't empty as it closes), and whether it's showing. */
  const [which, setWhich] = useState<"date" | "time">("date");
  const [open, setOpen] = useState(false);
  const fields = useRef<HTMLDivElement>(null);
  const toggle = (picker: "date" | "time") => {
    if (open && which === picker) return setOpen(false);
    setWhich(picker);
    setOpen(true);
  };

  // A bookable boat has at least one length; the first is picked to start with.
  const rate = options.rates.find((r) => r.rateId === rateId) ?? options.rates[0];
  // The start picked for one length stays picked for another. Where the new
  // length doesn't fit from it (it would run past closing, or into a booking),
  // the card says so and asks for another start; the pick itself is kept, so
  // going back to the first length brings it back.
  const times = useBoatTimeSlots({ date, options, rate });
  const startFits =
    minute === null || !times.ready || times.slots.some((slot) => slot.minute === minute);
  const startsAt =
    date && minute !== null && startFits ? atLocalMinutes(date, minute, options.timezone) : null;

  // The times depend on the day, so the day is asked for first.
  const picker =
    which === "time" && date ? (
      <BookingTimeList
        date={date}
        options={options}
        rate={rate}
        selectedMinute={startFits ? minute : null}
        onSelect={(m) => {
          setMinute(m);
          setOpen(false);
        }}
      />
    ) : (
      <BookingCalendar
        options={options}
        selected={date}
        onSelect={(day) => {
          // A start picked for another day doesn't carry over.
          if (day !== date) setMinute(null);
          setDate(day);
          // Straight on to the times for that day.
          setWhich("time");
        }}
      />
    );

  return (
    <div className={cn("space-y-4", !inDrawer && "rounded-card bg-background p-5 shadow-raised")}>
      <PriceHeader rate={rate} />

      {options.rates.length > 1 ? (
        <ChoiceChips
          label="Length"
          name={lengthName}
          value={rate.rateId}
          onChange={setRateId}
          options={options.rates.map((r) => ({
            value: r.rateId,
            label: r.label,
            hint: formatCents(r.priceCents, { showZeroCents: false }),
          }))}
        />
      ) : null}

      {/* One group: the day and the start side by side, the guests under them. */}
      <Popover open={!inDrawer && open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <div ref={fields} className="overflow-hidden rounded-control border border-border-strong">
            <div className="grid grid-cols-2 divide-x divide-border-strong border-b border-border-strong">
              <PickerCell
                name="Date"
                value={date ? dateLabel(date) : undefined}
                placeholder="Add date"
                open={open && which === "date"}
                onClick={() => toggle("date")}
              />
              <PickerCell
                name="Start time"
                value={
                  minute !== null && startsAt
                    ? `${clockLabel(minute)} ${zoneLabel(startsAt, options.timezone)}`
                    : undefined
                }
                placeholder="Add time"
                open={open && which === "time"}
                // Before a day is picked, this opens the calendar.
                onClick={() => (date ? toggle("time") : setOpen(true))}
              />
            </div>
            {inDrawer && open ? (
              <div className="border-b border-border-strong p-3.5">{picker}</div>
            ) : null}
            <GuestsRow value={guests} max={Math.max(1, options.capacity)} onChange={setGuests} />
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          sideOffset={8}
          // A click on the group's own cells is theirs to handle: they switch or close the picker.
          onInteractOutside={(event) => {
            if (fields.current?.contains(event.target as Node)) event.preventDefault();
          }}
          // There's no trigger to hand focus back to, so it goes to the group's first cell.
          onCloseAutoFocus={() => {
            if (document.activeElement === document.body) {
              fields.current?.querySelector("button")?.focus();
            }
          }}
          className="w-[var(--radix-popover-trigger-width)]"
        >
          {picker}
        </PopoverContent>
      </Popover>

      {minute !== null && !startFits ? (
        <p role="status" className="text-sm text-warning">
          {clockLabel(minute)} isn&apos;t open for {rate.label}. Pick another start time.
        </p>
      ) : null}

      <div>
        <Button
          size="lg"
          className="w-full"
          disabled={!startsAt || leaving}
          onClick={() => {
            if (!startsAt) return;
            const href = bookingHref(options.boatId, {
              startsAt,
              endsAt: rateEndsAt(startsAt, rate, options.timezone),
              guests,
            });
            // The button spins until the booking page is ready to show.
            startLeaving(() => router.push(href));
          }}
        >
          {leaving ? (
            <Loader2 className="animate-spin" aria-label="Opening" />
          ) : rate.instant ? (
            "Reserve"
          ) : (
            "Request to book"
          )}
        </Button>
        <p className="mt-2.5 text-center text-sm text-muted-foreground">
          {rate.instant ? "You won't be charged yet" : "No payment until the owner confirms"}
        </p>
      </div>

      {startsAt ? (
        <PriceLines
          lines={rateLines(rate, options.cleaningFeeCents)}
          total={formatCents(rate.priceCents + rate.serviceFeeCents)}
        />
      ) : null}
    </div>
  );
}
