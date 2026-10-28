"use client";

import { useId, useState } from "react";
import { Check, Plus } from "lucide-react";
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
import { cn } from "@/shared/lib/utils/general-utils";
import type { OwnerAccountOption } from "../owner-accounts.types";

/**
 * Pick which owner a boat belongs to, in a trigger that looks like every
 * other form control (FieldButton). KOS fleet is listed first. With
 * `onNewOwner`, the list ends in New owner, which hands over what was typed
 * in the search (the caller opens the New owner sheet).
 */
export function OwnerAccountPicker({
  owners,
  value,
  onChange,
  onNewOwner,
  invalid,
  className,
}: {
  owners: OwnerAccountOption[];
  value: string;
  onChange: (accountId: string) => void;
  onNewOwner?: (search: string) => void;
  invalid?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const listId = useId();
  const selected = owners.find((o) => o.id === value);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <FieldButton
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-invalid={invalid || undefined}
          empty={!selected}
          className={className}
        >
          {selected?.name ?? "Choose the owner"}
        </FieldButton>
      </PopoverTrigger>
      <PopoverContent
        id={listId}
        align="start"
        // The bracket form, so cn() drops PopoverContent's own w-72 (it doesn't know w-(--x)).
        className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0"
      >
        <Command>
          <CommandInput placeholder="Search owners…" value={search} onValueChange={setSearch} />
          <CommandList className="max-h-72">
            <CommandEmpty className="px-3 py-2 text-sm text-muted-foreground">
              {onNewOwner
                ? "No owner by that name."
                : "No owner by that name. Add one from People."}
            </CommandEmpty>
            <CommandGroup>
              {owners.map((owner) => (
                <CommandItem
                  key={owner.id}
                  value={`${owner.name} ${owner.id}`}
                  onSelect={() => {
                    onChange(owner.id);
                    setOpen(false);
                  }}
                >
                  <Check
                    aria-hidden
                    className={cn("mr-2 size-4", owner.id === value ? "opacity-100" : "opacity-0")}
                  />
                  <span className="truncate">{owner.name}</span>
                  {owner.isHouse ? (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                      Kept by KOS
                    </span>
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          {onNewOwner ? (
            <button
              type="button"
              className="flex w-full items-center gap-2 border-t border-border px-3 py-2.5 text-left text-sm font-medium text-foreground outline-none hover:bg-accent focus-visible:bg-accent"
              onClick={() => {
                setOpen(false);
                onNewOwner(search.trim());
                setSearch("");
              }}
            >
              <Plus aria-hidden className="size-4 text-muted-foreground" />
              New owner
            </button>
          ) : null}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
