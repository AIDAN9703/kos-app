"use client";

import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { markNoShowAction, reopenTripAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import { activeBoats, pageRights } from "./trip-page-rules";
import { useTripDialogs } from "./TripDialogs";
import { useTripRunner } from "./TripRunner";

/**
 * The header's ⋯ (PORTALS 9.3), for what doesn't deserve its own button
 * (facts are edited in place in Trip details, the price from the money
 * card): Copy the guest's link (their trip page), then the team's: Mark
 * lost (nothing was received), Reserve with pay later, No-show, Reopen, and
 * Cancel and refund (money was received). Who it's assigned to is changed
 * on the contact line, and who brought it on the money card.
 */
export function TripHeaderActions({ trip }: { trip: TripPageVM }) {
  const run = useTripRunner();
  const open = useTripDialogs();
  const { toast } = useToast();
  const [now] = useState(() => Date.now());
  const rights = pageRights(trip);
  const v = trip.viewer;
  // A no-show completes the trip, which waits until its last boat is back.
  const boats = activeBoats(trip);
  const ended = boats.length > 0 && boats.every((b) => new Date(b.endsAt).getTime() <= now);
  const received = trip.money.receivedCents > 0;
  const notBooked = trip.stage === "REQUESTED" || trip.stage === "QUOTED";

  const items = {
    copyLink: rights.canSend,
    // Booked trips too: their balance then stops being overdue (rule 6.2).
    payLater:
      v.canPayLater &&
      rights.editOpen &&
      trip.payLaterReason === null &&
      (notBooked || trip.money.balanceCents > 0),
    noShow:
      v.canEdit &&
      !trip.noShow &&
      (trip.stage === "COMPLETED" ||
        ((trip.stage === "RESERVED" || trip.stage === "CONFIRMED") && ended)),
    reopen: v.canEdit && trip.stage === "LOST",
    lost: v.canMarkLost && rights.open && !received,
    cancel: v.canCancelPaid && rights.editOpen && received,
  };
  const anyItem = Object.values(items).some(Boolean);
  const anyStep = items.lost || items.payLater || items.noShow || items.reopen;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/profile/trips/${trip.tripId}`);
      toast({ title: "Link copied", description: "Their trip page, to pay and see the details." });
    } catch {
      toast({ title: "Couldn't copy the link", variant: "destructive" });
    }
  }

  return (
    <>
      {anyItem ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* As tall as the gold button beside it. */}
            <Button
              variant="glass"
              size="icon-round"
              className="size-11"
              aria-label="More for this trip"
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {items.copyLink ? (
              <DropdownMenuItem onSelect={() => void copyLink()}>
                Copy the guest&apos;s link
              </DropdownMenuItem>
            ) : null}
            {items.copyLink && anyStep ? <DropdownMenuSeparator /> : null}
            {items.lost ? (
              <DropdownMenuItem onSelect={() => open({ kind: "lost" })}>Mark lost</DropdownMenuItem>
            ) : null}
            {items.payLater ? (
              <DropdownMenuItem onSelect={() => open({ kind: "pay-later" })}>
                Reserve with pay later
              </DropdownMenuItem>
            ) : null}
            {items.noShow ? (
              <DropdownMenuItem onSelect={() => void run(() => markNoShowAction(trip.tripId))}>
                No-show
              </DropdownMenuItem>
            ) : null}
            {items.reopen ? (
              <DropdownMenuItem onSelect={() => void run(() => reopenTripAction(trip.tripId))}>
                Reopen
              </DropdownMenuItem>
            ) : null}
            {items.cancel ? (
              <>
                {items.copyLink || anyStep ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={() => open({ kind: "cancel-refund" })}
                >
                  Cancel and refund
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </>
  );
}
