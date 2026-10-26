"use client";

import { useId, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { CalendarDays, Clock, Minus, Plus, Users } from "lucide-react";
import { SegmentedPills } from "@/shared/admin/filters";
import { Calendar } from "@/shared/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import type { LocalDate } from "@/shared/domain/local-time";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  SLOT_LENGTHS,
  clockLabel,
  dateLabel,
  formatSlotLength,
  formatStartMinute,
  parseSlotLength,
  startChoices,
  slotLengthLabel,
  type SlotLength,
} from "../domain/slot";

/**
 * The fields of a slot (PORTALS 9.4, 9.5): date, start, length chips and
 * guests, as round pills. Find a free boat lays them out in a row; the
 * composer's When and who in a grid. Each is controlled.
 */

/** The pill every field sits in. */
const FIELD =
  "flex h-11 w-full min-w-0 items-center gap-2.5 rounded-full border border-glass-border bg-glass-inset px-4 text-sm text-foreground";

/** A field's label above it, lined up with the pill's text. */
export function SlotLabel({ htmlFor, id, children }: { htmlFor?: string; id?: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} id={id} className="mb-1.5 block px-2 text-xs font-semibold text-muted-foreground">
      {children}
    </label>
  );
}

/** A day, from a calendar in a popover. */
export function DateField({
  value,
  onChange,
  label = "Date",
  placeholder = "Pick a day",
  className,
}: {
  value: LocalDate | null;
  onChange: (date: LocalDate) => void;
  label?: string;
  placeholder?: string;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <SlotLabel htmlFor={id}>{label}</SlotLabel>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button id={id} type="button" className={cn(FIELD, "text-left transition-colors hover:bg-glass-strong")}>
            <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className={cn("truncate", !value && "text-muted-foreground")}>
              {value ? dateLabel(value) : placeholder}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto rounded-2xl p-0">
          <Calendar
            mode="single"
            selected={value ? new Date(`${value}T00:00:00`) : undefined}
            defaultMonth={value ? new Date(`${value}T00:00:00`) : undefined}
            onSelect={(day) => {
              if (!day) return;
              // The calendar hands back the browser's midnight: its calendar fields are the day.
              onChange(format(day, "yyyy-MM-dd"));
              setOpen(false);
            }}
            initialFocus
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** A start time on the half hour (the boat's clock). */
export function StartField({
  value,
  onChange,
  className,
}: {
  value: number;
  onChange: (minute: number) => void;
  className?: string;
}) {
  const id = useId();
  const choices = startChoices();
  const options = choices.includes(value) ? choices : [...choices, value].sort((a, b) => a - b);
  return (
    <div className={className}>
      <SlotLabel htmlFor={id}>Start</SlotLabel>
      <Select value={formatStartMinute(value)} onValueChange={(v) => onChange(Number(v.slice(0, 2)) * 60 + Number(v.slice(3)))}>
        <SelectTrigger id={id} className={cn(FIELD, "justify-between")}>
          <span className="flex min-w-0 items-center gap-2.5">
            <Clock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {options.map((m) => (
            <SelectItem key={m} value={formatStartMinute(m)}>
              {clockLabel(m)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** The length chips: 2, 3, 4, 6, 8 hours and Day, plus an odd length already chosen. */
export function LengthField({
  value,
  onChange,
  style,
  aside,
  className,
}: {
  value: SlotLength;
  onChange: (length: SlotLength) => void;
  /** "4h" in the calendar's bar, "4 hours" in the composer. */
  style: "short" | "long";
  /** Beside the chips: the composer's "10:00 AM–2:00 PM". */
  aside?: ReactNode;
  className?: string;
}) {
  const lengths = SLOT_LENGTHS.includes(value) ? SLOT_LENGTHS : [...SLOT_LENGTHS, value];
  return (
    <div className={className}>
      <SlotLabel>Length</SlotLabel>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
          <SegmentedPills
            label="Length"
            value={formatSlotLength(value)}
            onChange={(v) => {
              const length = parseSlotLength(v);
              if (length !== null) onChange(length);
            }}
            options={lengths.map((l) => ({ value: formatSlotLength(l), label: slotLengthLabel(l, style) }))}
            className="h-11"
          />
        </div>
        {aside}
      </div>
    </div>
  );
}

/** How many guests, typed or stepped. */
export function GuestsField({
  value,
  onChange,
  className,
}: {
  /** The typed text, so the field can be cleared while typing. */
  value: string;
  onChange: (text: string) => void;
  className?: string;
}) {
  const id = useId();
  const n = Number.parseInt(value, 10);
  const step = (by: number) => onChange(String(Math.max(1, (Number.isFinite(n) ? n : 0) + by)));
  return (
    <div className={className}>
      <SlotLabel htmlFor={id}>Guests</SlotLabel>
      <div className={cn(FIELD, "pr-1.5")}>
        <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          id={id}
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
          className="h-full min-w-0 flex-1 bg-transparent outline-none"
        />
        <button
          type="button"
          aria-label="Fewer guests"
          onClick={() => step(-1)}
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
        >
          <Minus className="size-4" />
        </button>
        <button
          type="button"
          aria-label="More guests"
          onClick={() => step(1)}
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
        >
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}
