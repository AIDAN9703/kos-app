"use client";

import { useId, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import type { LocalDate } from "@/shared/domain/local-time";
import {
  SLOT_LENGTHS,
  clockLabel,
  formatSlotLength,
  formatStartMinute,
  parseSlotLength,
  startChoices,
  slotLengthLabel,
  type SlotLength,
} from "../domain/slot";

/**
 * The fields of a slot (PORTALS 9.4, 9.5): date, start, length pills and
 * guests, in the same Field and control look as every other form. Find a
 * free boat lays them out in a row. Each is controlled.
 */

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
  return (
    <Field label={label} htmlFor={id} className={className}>
      <DatePicker id={id} value={value} onChange={onChange} placeholder={placeholder} />
    </Field>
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
    <Field label="Start" htmlFor={id} className={className}>
      <Select
        value={formatStartMinute(value)}
        onValueChange={(v) => onChange(Number(v.slice(0, 2)) * 60 + Number(v.slice(3)))}
      >
        <SelectTrigger id={id}>
          <SelectValue>{clockLabel(value)}</SelectValue>
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {options.map((m) => (
            <SelectItem key={m} value={formatStartMinute(m)}>
              {clockLabel(m)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** The length pills: 2, 3, 4, 6, 8 hours and Day, plus an odd length already chosen. */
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
  /** Beside the pills: the composer's "10:00 AM–2:00 PM". */
  aside?: ReactNode;
  className?: string;
}) {
  const lengths = SLOT_LENGTHS.includes(value) ? SLOT_LENGTHS : [...SLOT_LENGTHS, value];
  return (
    <Field label="Length" className={className}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* A phone scrolls the pills in their own row, not the page. */}
        <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
          <SegmentedPills
            label="Length"
            value={formatSlotLength(value)}
            onChange={(v) => {
              const length = parseSlotLength(v);
              if (length !== null) onChange(length);
            }}
            options={lengths.map((l) => ({
              value: formatSlotLength(l),
              label: slotLengthLabel(l, style),
            }))}
          />
        </div>
        {aside}
      </div>
    </Field>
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
    <Field label="Guests" htmlFor={id} className={className}>
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
        />
        <Button
          type="button"
          variant="glass"
          size="icon"
          aria-label="Fewer guests"
          className="size-9 shrink-0 rounded-full border-0"
          onClick={() => step(-1)}
        >
          <Minus />
        </Button>
        <Button
          type="button"
          variant="glass"
          size="icon"
          aria-label="More guests"
          className="size-9 shrink-0 rounded-full border-0"
          onClick={() => step(1)}
        >
          <Plus />
        </Button>
      </div>
    </Field>
  );
}
