"use client";

import { Check, ChevronDown } from "lucide-react";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { adminInitials } from "@/shared/lib/utils/people-display";
import { assignTripAction, claimTripAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import { useTripRunner } from "./TripRunner";

function Avatar({ name }: { name: string }) {
  return (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-[10px] font-semibold text-foreground">
      {adminInitials(name) || "?"}
    </span>
  );
}

const Dot = () => (
  <span className="text-muted-foreground" aria-hidden>
    ·
  </span>
);

/**
 * The header's contact line (PORTALS 9.3), under the name and the photo:
 * the guest's email and phone (each copies on click), then who it's
 * assigned to, changed in place (admins), or Claim for an unassigned trip.
 */
export function ContactBand({
  trip,
  staff,
}: {
  trip: TripPageVM;
  /** Who the trip can be assigned to (trip:assign), else empty. */
  staff: { userId: string; name: string }[];
}) {
  const run = useTripRunner();
  const { customer, viewer } = trip;
  const assigned = trip.staff;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-glass-border px-4 py-2.5 text-sm md:px-6">
      {customer.email ? (
        <CopyableText value={customer.email} label="email" className="text-sm text-foreground" />
      ) : (
        <span className="text-muted-foreground">No email</span>
      )}
      {customer.phone ? (
        <>
          <Dot />
          <CopyableText value={customer.phone} label="phone" className="text-sm text-foreground" />
        </>
      ) : null}
      <Dot />
      {viewer.canAssign && staff.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 font-semibold text-foreground transition-colors hover:bg-foreground/10"
            >
              {assigned ? `Assigned to ${assigned.name}` : "Unassigned"}
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-72 w-56 overflow-y-auto rounded-xl">
            {staff.map((s) => (
              <DropdownMenuItem
                key={s.userId}
                onSelect={() => {
                  if (s.userId !== assigned?.userId) void run(() => assignTripAction(trip.tripId, s.userId));
                }}
              >
                <Avatar name={s.name} />
                <span className="min-w-0 flex-1 truncate">
                  {s.name}
                  {s.userId === viewer.userId ? " (me)" : ""}
                </span>
                {s.userId === assigned?.userId ? <Check className="size-4" /> : null}
              </DropdownMenuItem>
            ))}
            {assigned ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void run(() => assignTripAction(trip.tripId, null))}>
                  Unassign
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : assigned ? (
        <span className="font-semibold">Assigned to {assigned.name}</span>
      ) : (
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">Unassigned</span>
          <Button
            variant="glass"
            size="sm"
            className="h-7 border-0 px-3 text-xs"
            onClick={() => void run(() => claimTripAction(trip.tripId))}
          >
            Claim
          </Button>
        </span>
      )}
    </div>
  );
}
