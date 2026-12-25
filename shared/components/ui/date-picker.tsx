"use client";

import { useState, type AriaAttributes } from "react";
import { format } from "date-fns";
import { CalendarDays } from "lucide-react";
import { Calendar } from "./calendar";
import { FieldButton } from "./field-button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

/** "Sat, Nov 21": a plain calendar day in words. */
function dayWords(day: Date): string {
  return format(day, "EEE, MMM d");
}

/**
 * A day, picked from a calendar in a popover. `value` is a plain calendar
 * day ("2026-11-21", no time or zone); so is what `onChange` gets. The
 * trigger is a field (FieldButton) with the calendar icon in front. Wrap it
 * in a Field and pass the Field's `htmlFor` as `id`. In a form's
 * FormControl, the control's `aria-describedby` and `aria-invalid` reach the
 * trigger too, so its error is linked and shown without passing `invalid`.
 * `max` is the last day that can be picked (today, for money that already moved).
 */
export function DatePicker({
  id,
  value,
  onChange,
  max,
  placeholder = "Pick a day",
  invalid,
  className,
  "aria-describedby": describedBy,
  "aria-invalid": ariaInvalid,
}: {
  id?: string;
  value: string | null;
  onChange: (day: string) => void;
  max?: string;
  placeholder?: string;
  invalid?: boolean;
  className?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: AriaAttributes["aria-invalid"];
}) {
  const [open, setOpen] = useState(false);
  // Local midnight of that day: the calendar works in the browser's days.
  const day = value ? new Date(`${value}T00:00:00`) : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FieldButton
          id={id}
          icon={CalendarDays}
          chevron={false}
          empty={!day}
          // FieldButton adds its own value's id to the description.
          aria-describedby={describedBy}
          aria-invalid={invalid || ariaInvalid || undefined}
          className={className}
        >
          {day ? dayWords(day) : placeholder}
        </FieldButton>
      </PopoverTrigger>
      {/* A set width: the calendar's table has none of its own. */}
      <PopoverContent
        align="start"
        className="w-[280px] max-w-[calc(100vw-2rem)] overflow-hidden p-0"
      >
        <Calendar
          mode="single"
          navLayout="around"
          selected={day}
          defaultMonth={day}
          disabled={max ? { after: new Date(`${max}T00:00:00`) } : undefined}
          onSelect={(picked) => {
            if (!picked) return;
            // The calendar hands back the browser's midnight: its calendar fields are the day.
            onChange(format(picked, "yyyy-MM-dd"));
            setOpen(false);
          }}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}
