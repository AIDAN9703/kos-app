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
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Switch } from "@/shared/components/ui/switch";
import { Textarea } from "@/shared/components/ui/textarea";
import { addTripBoatAction, dropTripBoatAction, swapTripBoatAction } from "../../trip.actions";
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
        className="rounded-full px-5 font-semibold"
        disabled={busy || disabled}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : label}
      </Button>
    </DialogFooter>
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
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Change {boat.boatName}</DialogTitle>
            <DialogDescription>
              Same times and guests on another boat. Its owner needs to OK the trip, and a confirmed
              trip goes back to Reserved.
            </DialogDescription>
          </DialogHeader>
          <Field label="New boat">
            <BoatSelect
              value={boatId}
              selectedBoat={picked}
              onChange={(id, next) => {
                setBoatId(id);
                setPicked(next);
              }}
              placeholder="Pick a boat"
            />
          </Field>
          <label className="flex items-start gap-3 text-sm">
            <Switch checked={reprice} onCheckedChange={setReprice} className="mt-0.5" />
            <span className="font-medium">
              Price it from the new boat
              <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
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
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Drop {boat.boatName}</DialogTitle>
            <DialogDescription>
              Its charter, cleaning and add-ons come off the price and its dates are freed. Any
              refund is a separate step, and the owner&apos;s pay waits until you decide it.
            </DialogDescription>
          </DialogHeader>
          <Field label="Why it's dropped" htmlFor="drop-boat-reason" required>
            <Textarea
              id="drop-boat-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="The owner's engine is down"
              rows={2}
              className="resize-none"
            />
          </Field>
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl sm:max-w-lg">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Add a boat</DialogTitle>
            <DialogDescription>
              Same guest, same trip, one payment. It&apos;s priced from the boat&apos;s rate when
              one fits; change it with the pencil on Guest pays.
            </DialogDescription>
          </DialogHeader>
          <Field label="Boat">
            <BoatSelect
              value={boatId}
              selectedBoat={picked}
              onChange={(id, next) => {
                setBoatId(id);
                setPicked(next);
              }}
              placeholder="Pick a boat"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start" htmlFor="add-boat-start">
              <DateTimePicker
                id="add-boat-start"
                value={startsAt}
                onChange={setStartsAt}
                timeZone={trip.timezone}
              />
            </Field>
            <Field label="End" htmlFor="add-boat-end">
              <DateTimePicker
                id="add-boat-end"
                value={endsAt}
                onChange={setEndsAt}
                timeZone={trip.timezone}
              />
            </Field>
          </div>
          {/* Guests is a short number, so it takes a narrow column. */}
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <Field label="Guests" htmlFor="add-boat-guests">
              <Input
                id="add-boat-guests"
                type="number"
                min={1}
                value={guests}
                onChange={(e) => setGuests(e.target.value)}
              />
            </Field>
            <Field label="Pickup" htmlFor="add-boat-pickup" optional>
              <Input
                id="add-boat-pickup"
                value={pickup}
                onChange={(e) => setPickup(e.target.value)}
                placeholder="Marina or dock"
              />
            </Field>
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
