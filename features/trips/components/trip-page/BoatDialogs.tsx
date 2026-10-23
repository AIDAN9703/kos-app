"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { BoatSelect } from "@/features/boats/components/BoatSelect";
import type { BoatForAdminSelect } from "@/features/boats/boat.types";
import { Button } from "@/shared/components/ui/button";
import { DateTimePicker } from "@/shared/components/ui/date-time-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { Switch } from "@/shared/components/ui/switch";
import { Textarea } from "@/shared/components/ui/textarea";
import {
  addTripBoatAction,
  confirmTripBoatAction,
  dropTripBoatAction,
  swapTripBoatAction,
} from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import { useTripRunner } from "./TripRunner";

type Boat = TripPageVM["boats"][number];

/** Dialog footer buttons: a quiet Cancel and the action. */
function Footer({
  onCancel,
  busy,
  disabled,
  label,
  destructive,
}: {
  onCancel: () => void;
  busy: boolean;
  disabled?: boolean;
  label: string;
  destructive?: boolean;
}) {
  return (
    <DialogFooter className="gap-2">
      <Button type="button" variant="glass" className="border-0" onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      <Button
        type="submit"
        variant={destructive ? "destructive" : "default"}
        className="rounded-full px-5"
        disabled={busy || disabled}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : label}
      </Button>
    </DialogFooter>
  );
}

/** Record the owner's yes for this boat, with how they said it (rule 6.3). */
export function OwnerOkDialog({
  tripId,
  boat,
  open,
  onOpenChange,
}: {
  tripId: string;
  boat: Boat;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const run = useTripRunner();
  const [note, setNote] = useState(boat.ownerConfirmationNote ?? "");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() =>
      confirmTripBoatAction(tripId, { tripBoatId: boat.tripBoatId, note })
    );
    setBusy(false);
    if (r.ok) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>The owner&apos;s OK for {boat.boatName}</DialogTitle>
            <DialogDescription>
              Note how {boat.ownerName} confirmed: a call, a text, an email. Once every boat has
              its OK and a captain, the trip is confirmed and the guest is told.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Called Mike, he's in for Saturday"
            rows={3}
            className="resize-none rounded-xl"
          />
          <Footer
            onCancel={() => onOpenChange(false)}
            busy={busy}
            disabled={!note.trim()}
            label="Record the OK"
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Move a trip boat to another boat: the new owner must OK it again. */
export function SwapBoatDialog({
  tripId,
  boat,
  open,
  onOpenChange,
}: {
  tripId: string;
  boat: Boat;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const run = useTripRunner();
  const [boatId, setBoatId] = useState("");
  const [picked, setPicked] = useState<BoatForAdminSelect | null>(null);
  const [reprice, setReprice] = useState(true);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!boatId) return;
    setBusy(true);
    const r = await run((ack) =>
      swapTripBoatAction(tripId, {
        tripBoatId: boat.tripBoatId,
        boatId,
        reprice,
        acknowledgeWarnings: ack,
      })
    );
    setBusy(false);
    if (r.ok) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Change {boat.boatName}</DialogTitle>
            <DialogDescription>
              Same times and guests on another boat. Its owner needs to OK the trip, and a
              confirmed trip goes back to Reserved.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>New boat</Label>
            <BoatSelect
              value={boatId}
              selectedBoat={picked}
              onChange={(id, next) => {
                setBoatId(id);
                setPicked(next);
              }}
              placeholder="Pick a boat"
            />
          </div>
          <label className="flex items-start gap-3 text-sm">
            <Switch checked={reprice} onCheckedChange={setReprice} className="mt-0.5" />
            <span>
              Price it from the new boat
              <span className="block text-xs text-muted-foreground">
                Off keeps today&apos;s charter and cleaning amounts.
              </span>
            </span>
          </label>
          <Footer
            onCancel={() => onOpenChange(false)}
            busy={busy}
            disabled={!boatId}
            label="Change boat"
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Take a boat off the trip (rule 7.5): its lines go, its owner pay waits on a decision. */
export function DropBoatDialog({
  tripId,
  boat,
  open,
  onOpenChange,
}: {
  tripId: string;
  boat: Boat;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const run = useTripRunner();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() => dropTripBoatAction(tripId, { tripBoatId: boat.tripBoatId, reason }));
    setBusy(false);
    if (r.ok) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Drop {boat.boatName}</DialogTitle>
            <DialogDescription>
              Its charter, cleaning and add-ons come off the price and its dates are freed. Any
              refund is a separate step, and the owner&apos;s pay waits until you decide it.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why is the boat dropped?"
            rows={2}
            className="resize-none rounded-xl"
          />
          <Footer
            onCancel={() => onOpenChange(false)}
            busy={busy}
            disabled={!reason.trim()}
            label="Drop boat"
            destructive
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Another boat on the same trip, for the same guest (a charter party). */
export function AddBoatDialog({
  trip,
  open,
  onOpenChange,
}: {
  trip: TripPageVM;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const run = useTripRunner();
  const first = trip.boats.find((b) => b.removedAt === null);
  const [boatId, setBoatId] = useState("");
  const [picked, setPicked] = useState<BoatForAdminSelect | null>(null);
  const [startsAt, setStartsAt] = useState(first ? first.startsAt.toISOString() : "");
  const [endsAt, setEndsAt] = useState(first ? first.endsAt.toISOString() : "");
  const [guests, setGuests] = useState(String(first?.guestCount ?? 2));
  const [pickup, setPickup] = useState(first?.pickupLocation ?? "");
  const [busy, setBusy] = useState(false);
  const guestCount = Number.parseInt(guests, 10);
  const ready = Boolean(boatId && startsAt && endsAt && guestCount >= 1);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const r = await run((ack) =>
      addTripBoatAction({
        tripId: trip.tripId,
        boat: { boatId, startsAt, endsAt, guestCount, pickupLocation: pickup },
        acknowledgeWarnings: ack,
      })
    );
    setBusy(false);
    if (r.ok) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add a boat</DialogTitle>
            <DialogDescription>
              Same guest, same trip, one payment. It&apos;s priced from the boat&apos;s rate when one
              fits; change it from Edit trip.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Boat</Label>
            <BoatSelect
              value={boatId}
              selectedBoat={picked}
              onChange={(id, next) => {
                setBoatId(id);
                setPicked(next);
              }}
              placeholder="Pick a boat"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Start</Label>
              <DateTimePicker value={startsAt} onChange={setStartsAt} timeZone={trip.timezone} />
            </div>
            <div className="space-y-1.5">
              <Label>End</Label>
              <DateTimePicker value={endsAt} onChange={setEndsAt} timeZone={trip.timezone} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
            <div className="space-y-1.5">
              <Label>Guests</Label>
              <Input
                type="number"
                min={1}
                value={guests}
                onChange={(e) => setGuests(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Pickup</Label>
              <Input
                value={pickup}
                onChange={(e) => setPickup(e.target.value)}
                placeholder="Marina or dock"
              />
            </div>
          </div>
          <Footer
            onCancel={() => onOpenChange(false)}
            busy={busy}
            disabled={!ready}
            label="Add boat"
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
