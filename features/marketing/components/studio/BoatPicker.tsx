"use client";

import { useId, useState } from "react";
import { Check } from "lucide-react";
import type { StudioPage } from "@/features/marketing/studio.types";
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
import { boatFacts } from "./studio-words";

const ANY_BOAT = "Any boat";

/** The boat ideas are about, found by name in the live fleet; any boat until one is picked. */
export function BoatPicker({
  id,
  boats,
  value,
  onChange,
  invalid,
}: {
  id: string;
  boats: StudioPage["boats"];
  value: string | null;
  onChange: (boatId: string | null) => void;
  invalid: boolean;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const picked = boats.find((b) => b.id === value) ?? null;

  function pick(boatId: string | null) {
    onChange(boatId);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FieldButton
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-invalid={invalid}
          aria-describedby={`${id}-message`}
          chevron="updown"
        >
          {picked?.name ?? ANY_BOAT}
        </FieldButton>
      </PopoverTrigger>
      <PopoverContent
        id={listId}
        align="start"
        // The bracket form, so cn() drops PopoverContent's own w-72 (it doesn't know w-(--x)).
        className="w-[var(--radix-popover-trigger-width)] min-w-72 p-0"
      >
        {/* Its value is the id, since two boats can share a name: searched by name only. */}
        <Command
          filter={(_, typed, names) =>
            names?.join(" ").toLowerCase().includes(typed.trim().toLowerCase()) ? 1 : 0
          }
        >
          <CommandInput placeholder="Search boats" />
          <CommandList className="max-h-72">
            <CommandEmpty>No boats found.</CommandEmpty>
            <CommandGroup className="p-1">
              <CommandItem value="any" keywords={[ANY_BOAT]} onSelect={() => pick(null)}>
                <span className="flex-1">{ANY_BOAT}</span>
                {picked === null ? <Check aria-hidden /> : null}
              </CommandItem>
              {boats.map((boat) => (
                <CommandItem
                  key={boat.id}
                  value={boat.id}
                  keywords={[boat.name]}
                  onSelect={() => pick(boat.id)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{boat.name}</span>
                    <span className="block text-xs text-muted-foreground">{boatFacts(boat)}</span>
                  </span>
                  {boat.id === value ? <Check aria-hidden /> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
