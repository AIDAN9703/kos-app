"use client";

import { useId, useState } from "react";
import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { canCrop } from "@/features/marketing/domain/photo-sizes";
import { loadFleetPhotos } from "@/features/marketing/studio.actions";
import type { FleetPhotos } from "@/features/marketing/studio.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/shared/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Field } from "@/shared/components/ui/field";
import { FieldButton } from "@/shared/components/ui/field-button";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { cn } from "@/shared/lib/utils/general-utils";

const GRID = "grid grid-cols-2 gap-2 sm:grid-cols-3";
const TILE = "aspect-4/3 w-full rounded-xl";

/** A photo of the fleet for an email or a post: a boat, then one of its photos. */
export function FleetPhotosDialog({
  onSelect,
  onClose,
  onClosed,
}: {
  onSelect: (url: string) => void;
  onClose: () => void;
  /** It's gone: the place to put the keyboard back. */
  onClosed: () => void;
}) {
  const { data, isFetching, refetch } = useQuery({
    queryKey: ["marketing", "fleet-photos"],
    queryFn: async () => {
      const result = await loadFleetPhotos();
      if (!result.success || !result.data) throw new Error(result.error);
      return result.data;
    },
    retry: false,
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="sm:max-w-2xl"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle>Fleet photos</DialogTitle>
          <DialogDescription>Photos of active boats.</DialogDescription>
        </DialogHeader>
        {data ? (
          <BoatPhotos boats={data} onSelect={onSelect} />
        ) : isFetching ? (
          <div role="status" className={GRID}>
            <span className="sr-only">Loading photos</span>
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className={TILE} />
            ))}
          </div>
        ) : (
          <RetryPill onRetry={() => void refetch()}>Couldn&apos;t load the photos</RetryPill>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What the dialog holds once the photos are in: the first boat's, until another is picked. */
export function BoatPhotos({
  boats,
  onSelect,
}: {
  boats: FleetPhotos[];
  onSelect: (url: string) => void;
}) {
  const id = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const boat = boats.find((b) => b.boatId === picked) ?? boats[0];
  if (!boat) return <EmptyLine>No fleet photos.</EmptyLine>;
  return (
    <>
      <Field label="Boat" htmlFor={id}>
        <BoatPicker id={id} boats={boats} boat={boat} onPick={setPicked} />
      </Field>
      <ul className={GRID}>
        {boat.photos.map((url, i) => (
          <li key={url}>
            <button
              type="button"
              aria-label={`${boat.name}, photo ${i + 1} of ${boat.photos.length}`}
              onClick={() => onSelect(url)}
              className={cn(
                TILE,
                "relative block overflow-hidden bg-glass-inset transition-opacity outline-none hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring"
              )}
            >
              <Image
                src={url}
                alt=""
                fill
                sizes="(min-width: 640px) 200px, 50vw"
                // Next.js resizes photos from our own image host only: any other shows as it is.
                unoptimized={!canCrop(url)}
                className="object-cover"
              />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The fleet is too long for a plain list, so this one is searched. */
function BoatPicker({
  id,
  boats,
  boat,
  onPick,
}: {
  id: string;
  boats: FleetPhotos[];
  boat: FleetPhotos;
  onPick: (boatId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = `${id}-list`;
  return (
    // modal: over a dialog, only a modal one can be scrolled.
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FieldButton
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          chevron="updown"
        >
          {boat.name}
        </FieldButton>
      </PopoverTrigger>
      <PopoverContent
        id={listId}
        align="start"
        // The bracket form, so cn() drops PopoverContent's own w-72 (it doesn't know w-(--x)).
        className="w-[var(--radix-popover-trigger-width)] p-0"
      >
        {/* By name alone: two boats can share one, so an item's value is its id. */}
        <Command
          filter={(_, search, [name = ""] = []) =>
            name.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
          }
        >
          <CommandInput placeholder="Search boats" />
          <CommandList className="max-h-72">
            <CommandEmpty>No boats found.</CommandEmpty>
            <CommandGroup>
              {boats.map((b) => (
                <CommandItem
                  key={b.boatId}
                  value={b.boatId}
                  keywords={[b.name]}
                  onSelect={() => {
                    onPick(b.boatId);
                    setOpen(false);
                  }}
                >
                  <Check
                    aria-hidden
                    className={cn(b.boatId === boat.boatId ? "opacity-100" : "opacity-0")}
                  />
                  {b.name}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
