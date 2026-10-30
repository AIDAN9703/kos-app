"use client";

import * as React from "react";
import { format } from "date-fns";
import { convertBoatDateTimeToUTC, formatBoatLocal } from "@/shared/lib/utils/date-helpers";

import { cn } from "@/shared/lib/utils/general-utils";
import { Calendar } from "@/shared/components/ui/calendar";
import { Field } from "@/shared/components/ui/field";
import { FieldButton } from "@/shared/components/ui/field-button";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";

const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  const m = (i % 2) * 30;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
});

function to12Hour(time24: string): string {
  const [h, m] = time24.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

export interface DateTimePickerProps {
  value?: string;
  onChange?: (value: string) => void;
  name?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
  /**
   * The BOAT's IANA zone. What the user types is that boat's wall-clock time —
   * never the browser's — so an admin in another timezone books the hour the
   * captain actually expects. Falls back to the fleet default when unset.
   */
  timeZone?: string | null;
}

export function DateTimePicker({
  value,
  onChange,
  name,
  placeholder = "Pick a date and time",
  required,
  disabled,
  className,
  id,
  timeZone,
}: DateTimePickerProps) {
  const [open, setOpen] = React.useState(false);
  // The time for a day picked while nothing is stored yet.
  const [pickedTime, setPickedTime] = React.useState("09:00");
  const date = value ? new Date(value) : undefined;
  const isValid = date && !isNaN(date.getTime());
  // Boat-local wall clock for the stored instant (e.g. "2026-08-17", "08:00").
  const boatDateStr = isValid ? formatBoatLocal(date!, timeZone, "yyyy-MM-dd") : "";
  const boatTimeStr = isValid ? formatBoatLocal(date!, timeZone, "HH:mm") : "";
  // The boat's day at the browser's midnight (the calendar's days). From the string, not the
  // instant, so the grid opens on the boat's month even where the browser is on another day.
  const boatDay = boatDateStr ? new Date(`${boatDateStr}T00:00:00`) : undefined;
  const zoneLabel = formatBoatLocal(date ?? new Date(), timeZone, "zzz");
  // The stored minute exactly, from the first render: picking only a new day
  // keeps it, and the list offers a minute off the half hour (14:59) as-is.
  const time = boatTimeStr || pickedTime;
  const timeOptions = TIME_OPTIONS.includes(time) ? TIME_OPTIONS : [...TIME_OPTIONS, time].sort();

  /** dateStr is a plain calendar day; both are read as the BOAT's wall clock. */
  const apply = (dateStr: string, t: string) => {
    const iso = convertBoatDateTimeToUTC(dateStr, t, timeZone ?? null);
    if (iso) onChange?.(iso);
  };

  const onDateSelect = (d: Date | undefined) => {
    if (!d) return;
    // The calendar hands back local midnight — take its calendar fields as-is.
    apply(format(d, "yyyy-MM-dd"), time);
  };

  const onTimeSelect = (t: string) => {
    setPickedTime(t);
    apply(boatDateStr || format(new Date(), "yyyy-MM-dd"), t);
  };

  const display = isValid
    ? `${formatBoatLocal(date!, timeZone, "MMM d, yyyy")} at ${to12Hour(time)} ${zoneLabel}`
    : placeholder;

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <FieldButton id={id} disabled={disabled} empty={!isValid}>
            {display}
          </FieldButton>
        </PopoverTrigger>
        <PopoverContent
          className="overflow-hidden p-0"
          align="start"
          style={{ width: 280, maxWidth: "calc(100vw - 2rem)" }}
        >
          <Calendar
            mode="single"
            navLayout="around"
            selected={boatDay}
            defaultMonth={boatDay}
            onSelect={onDateSelect}
            initialFocus
          />
          <Field label="Time" htmlFor={id ? `${id}-time` : undefined} className="border-t p-3">
            <Select value={time} onValueChange={onTimeSelect}>
              <SelectTrigger id={id ? `${id}-time` : undefined}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {timeOptions.map((t) => (
                  <SelectItem key={t} value={t}>
                    {to12Hour(t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </PopoverContent>
      </Popover>
      <input type="hidden" name={name} value={value ?? ""} required={required} readOnly />
    </div>
  );
}
