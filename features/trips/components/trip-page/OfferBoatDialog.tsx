"use client";

import { useState } from "react";
import { FreeBoats, useFreeBoats } from "@/features/availability/components/FreeBoats";
import { slotOf } from "@/features/availability/domain/slot";
import type { SlotQuery } from "@/features/availability/fleet.types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { swapTripBoatAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import { dayWords } from "@/shared/domain/when-words";
import { withZoneIfAway } from "@/shared/domain/zone";
import { useTripRunner } from "./TripRunner";

type Boat = TripPageVM["boats"][number];

/**
 * Offer another boat (PORTALS 7.7, 7.8): after a no, or a late yes that found
 * the date taken, Find a free boat's answer for the same slot and group.
 * Picking one swaps the trip boat to it (priced from the new boat), and the
 * engine asks that boat's owner, or records its OK on its own. Opened from
 * the gold button, the owner line, and Needs you and Trips (?offer=).
 */
export function OfferBoatDialog({
  trip,
  boat,
  onClose,
}: {
  trip: TripPageVM;
  boat: Boat;
  onClose: () => void;
}) {
  const run = useTripRunner();
  const [busy, setBusy] = useState(false);
  const slot = slotOf(boat.startsAt, boat.endsAt, trip.timezone);
  const query: SlotQuery | null = slot
    ? {
        date: slot.date,
        startMinute: slot.startMinute,
        length: slot.length,
        guests: boat.guestCount,
        regionId: trip.regionId,
      }
    : null;
  // Answered as the page's portal shows it: no KOS keeps under /brokers, even for an admin.
  const { state, retry } = useFreeBoats(
    query,
    trip.viewer.basePath === "/admin/trips" ? "admin" : "broker"
  );

  async function pick(boatId: string) {
    if (busy || boatId === boat.boatId) return;
    setBusy(true);
    const r = await run((ack) =>
      swapTripBoatAction(trip.tripId, {
        tripBoatId: boat.tripBoatId,
        boatId,
        reprice: true,
        acknowledgeWarnings: ack,
      })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Offer another boat</DialogTitle>
          <DialogDescription>
            {trip.tripRef} · {dayWords(boat.startsAt, trip.timezone, new Date())},{" "}
            {withZoneIfAway(boat.startsAt, trip.timezone, "h:mm a")} · {boat.guestCount}{" "}
            {boat.guestCount === 1 ? "guest" : "guests"}. The boat you pick takes {boat.boatName}
            &apos;s place, and its owner is asked.
          </DialogDescription>
        </DialogHeader>
        <div className={busy ? "pointer-events-none opacity-60" : undefined}>
          <FreeBoats
            state={state}
            onRetry={retry}
            layout="rows"
            columns={2}
            limit={6}
            idle={
              <p className="text-sm text-muted-foreground">
                This trip&apos;s times can&apos;t be searched. Use Change boat instead.
              </p>
            }
            action={{
              kind: "pick",
              picked: [boat.boatId],
              onPick: (card) => void pick(card.boatId),
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
