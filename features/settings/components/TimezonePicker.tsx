"use client";

import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { timezoneWords } from "@/features/settings/domain/regions";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/shared/components/ui/command";
import { FieldButton } from "@/shared/components/ui/field-button";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { zoneCity } from "@/shared/domain/zone";
import { cn } from "@/shared/lib/utils/general-utils";

/** The zones offered first: where charters around here sail. */
const COMMON = [
  "America/New_York",
  "America/Chicago",
  "America/Nassau",
  "America/Santo_Domingo",
  "America/Puerto_Rico",
  "Europe/Athens",
];

/** "Eastern time (New York)" */
const zoneWords = (timezone: string) => `${timezoneWords(timezone)} (${zoneCity(timezone)})`;

/** Every time zone by its city, with a search. The value is its IANA name. */
export function TimezonePicker({
  id,
  value,
  onChange,
  disabled,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (timezone: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const others = useMemo(
    () =>
      open
        ? Intl.supportedValuesOf("timeZone").filter((z) => z.includes("/") && !COMMON.includes(z))
        : [],
    [open]
  );
  const item = (timezone: string) => (
    <CommandItem
      key={timezone}
      value={`${timezone.replaceAll("_", " ")} ${timezoneWords(timezone)}`}
      onSelect={() => {
        onChange(timezone);
        setOpen(false);
      }}
    >
      <Check
        aria-hidden
        className={cn("mr-2 size-4", value === timezone ? "opacity-100" : "opacity-0")}
      />
      {zoneWords(timezone)}
    </CommandItem>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FieldButton
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-message`}
          disabled={disabled}
          chevron="updown"
          empty={!value}
        >
          {value ? zoneWords(value) : "Select a time zone"}
        </FieldButton>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        // The bracket form, so cn() drops PopoverContent's own w-72 (it doesn't know w-(--x)).
        className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0"
      >
        <Command>
          <CommandInput placeholder="Search a city" />
          <CommandList className="max-h-72">
            <CommandEmpty className="px-3 py-2 text-sm text-muted-foreground">
              No time zone by that name. Try the nearest big city.
            </CommandEmpty>
            <CommandGroup heading="Common">{COMMON.map(item)}</CommandGroup>
            <CommandGroup heading="All">{others.map(item)}</CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
