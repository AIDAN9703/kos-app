"use client";

import { useId, useState } from "react";
import { Check, Ship, X } from "lucide-react";
import {
  useBoatsForAdminSelect,
  useBoatForAdminSelect,
} from "@/features/boats/hooks/useBoatsForAdminSelect";
import type { BoatForAdminSelect } from "@/features/boats/boat.types";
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
import { useDebounce } from "@/shared/lib/hooks/useDebounce";
import Image from "next/image";

interface BoatSelectProps {
  value: string;
  selectedBoat?: BoatForAdminSelect | null;
  onChange: (boatId: string, boat: BoatForAdminSelect | null) => void;
  placeholder?: string;
  disabled?: boolean;
  /** When false, hides the X control (e.g. booking must always have a boat). Default true. */
  showClearButton?: boolean;
}

export function BoatSelect({
  value,
  selectedBoat,
  onChange,
  placeholder = "Select boat",
  disabled,
  showClearButton = true,
}: BoatSelectProps) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearch = useDebounce(searchQuery, 300);

  // Fetch selected boat when we have value but no selectedBoat (e.g. from persistence)
  const { data: fetchedBoat } = useBoatForAdminSelect(value && !selectedBoat ? value : "");

  // Fetch boats based on search (search if 2+ chars, else show recent/all)
  const { data: boatsData, isLoading } = useBoatsForAdminSelect(
    debouncedSearch.length >= 2 ? debouncedSearch : undefined
  );
  const boats = boatsData ?? [];

  const displayBoat = selectedBoat ?? (value ? fetchedBoat : null);

  const handleSelectBoat = (boat: BoatForAdminSelect) => {
    onChange(boat.id, boat);
    setOpen(false);
    setSearchQuery("");
  };

  const handleClearSelection = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange("", null);
    setSearchQuery("");
  };

  return (
    <div className="relative">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <FieldButton
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            disabled={disabled}
            chevron="updown"
            empty={!displayBoat}
            // Room for the clear button laid over the trigger.
            valueClassName={showClearButton && displayBoat && !disabled ? "pr-6" : undefined}
          >
            {displayBoat?.name ?? placeholder}
          </FieldButton>
        </PopoverTrigger>
        <PopoverContent
          id={listId}
          align="start"
          // The bracket form, so cn() drops PopoverContent's own w-72 (it doesn't know w-(--x)).
          className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0"
        >
          <Command>
            <CommandInput
              placeholder="Search boats…"
              value={searchQuery}
              onValueChange={setSearchQuery}
            />
            <CommandList className="max-h-72">
              {isLoading && (
                <CommandEmpty className="py-6 text-center text-sm">Loading boats...</CommandEmpty>
              )}
              {!isLoading && boats.length === 0 && searchQuery.length < 2 && (
                <CommandEmpty className="py-6 text-center text-sm">
                  Type at least 2 characters to search
                </CommandEmpty>
              )}
              {!isLoading && boats.length === 0 && searchQuery.length >= 2 && (
                <CommandEmpty className="py-6 text-center text-sm">
                  No boats found for &quot;{searchQuery}&quot;
                </CommandEmpty>
              )}
              {!isLoading && boats.length > 0 && (
                <CommandGroup className="p-1">
                  {boats.map((boat) => (
                    <CommandItem
                      key={boat.id}
                      value={`${boat.name} ${boat.locationLabel ?? ""}`}
                      onSelect={() => handleSelectBoat(boat)}
                      className="cursor-pointer px-2 py-2"
                    >
                      <div className="flex items-center gap-3 w-full">
                        {boat.mainImage ? (
                          <div className="relative h-8 w-12 shrink-0 overflow-hidden rounded">
                            <Image
                              src={boat.mainImage}
                              alt={boat.name}
                              fill
                              className="object-cover"
                              sizes="48px"
                            />
                          </div>
                        ) : (
                          <div className="flex h-8 w-12 shrink-0 items-center justify-center rounded bg-muted">
                            <Ship className="h-4 w-4 text-muted-foreground" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-sm truncate">{boat.name}</div>
                          <div className="text-xs text-muted-foreground truncate">
                            {[boat.locationLabel, boat.capacity ? `${boat.capacity} guests` : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </div>
                        {boat.id === value && (
                          <Check className="ml-2 h-4 w-4 text-primary shrink-0" />
                        )}
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {showClearButton && displayBoat && !disabled && (
        <button
          type="button"
          className="absolute right-9 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
          onClick={handleClearSelection}
          aria-label="Clear selection"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
