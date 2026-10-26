"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, MoreHorizontal } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import {
  CANCEL_REASONS,
  LOST_REASONS,
  type CancelReason,
  type LostReason,
} from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import {
  assignTripAction,
  cancelTripAction,
  markNoShowAction,
  markTripLostAction,
  reopenTripAction,
  reserveWithoutPaymentAction,
  setBroughtByAction,
} from "../../trip.actions";
import { CANCEL_REASON_LABELS, LOST_REASON_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { activeBoats, pageRights } from "./trip-page-rules";
import { TripEditButton, useTripEditMode } from "./TripEditMode";
import { useTripRunner } from "./TripRunner";

type DialogKind = "lost" | "cancel" | "pay-later" | "brought-by" | null;

/**
 * The header's verbs: Edit trip (Done while editing), then the quiet ⋯ for
 * what doesn't deserve its own button: assign, who brought it, pay later,
 * and closing the trip (Lost when nothing was received, Cancel when money
 * was), reopening and a no-show. The everyday verbs live on their panels.
 */
export function TripHeaderActions({
  trip,
  staff,
}: {
  trip: TripPageVM;
  staff: { userId: string; name: string }[];
}) {
  const run = useTripRunner();
  const { editing } = useTripEditMode();
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [now] = useState(() => Date.now());
  const rights = pageRights(trip);
  // A no-show completes the trip, which waits until its last boat is back.
  const boats = activeBoats(trip);
  const ended = boats.length > 0 && boats.every((b) => new Date(b.endsAt).getTime() <= now);
  const v = trip.viewer;
  const received = trip.money.receivedCents > 0;
  const notBooked = trip.stage === "REQUESTED" || trip.stage === "QUOTED";
  const inquiryHref = trip.inquiryId
    ? `${v.basePath === "/admin/trips" ? "/admin/trips/leads" : "/brokers/inquiries"}/${trip.inquiryId}`
    : null;

  const items = {
    assign: v.canAssign,
    broughtBy: rights.canEdit,
    // Booked trips too: their balance then stops being overdue (rule 6.2).
    payLater:
      v.canPayLater &&
      rights.editOpen &&
      trip.payLaterReason === null &&
      (notBooked || trip.money.balanceCents > 0),
    lost: rights.editOpen && !received,
    cancel: v.canCancelPaid && rights.editOpen && received,
    reopen: rights.canEdit && trip.stage === "LOST",
    noShow:
      rights.canEdit &&
      !trip.noShow &&
      (trip.stage === "COMPLETED" ||
        ((trip.stage === "RESERVED" || trip.stage === "CONFIRMED") && ended)),
  };
  const anyItem = Object.values(items).some(Boolean) || inquiryHref !== null;

  return (
    <>
      {rights.canPrice || rights.editOpen ? <TripEditButton /> : null}
      {anyItem && !editing ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="glass"
              size="icon"
              className="size-9 border-0"
              aria-label="More for this trip"
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 rounded-xl">
            {items.assign ? (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Assign to</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-72 overflow-y-auto rounded-xl">
                  {staff.map((s) => (
                    <DropdownMenuItem
                      key={s.userId}
                      disabled={trip.staff?.userId === s.userId}
                      onSelect={() => void run(() => assignTripAction(trip.tripId, s.userId))}
                    >
                      {s.name}
                      {s.userId === v.userId ? " (me)" : ""}
                    </DropdownMenuItem>
                  ))}
                  {trip.staff ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => void run(() => assignTripAction(trip.tripId, null))}>
                        Unassign
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : null}
            {items.broughtBy ? (
              <DropdownMenuItem onSelect={() => setDialog("brought-by")}>Who brought it</DropdownMenuItem>
            ) : null}
            {inquiryHref ? (
              <DropdownMenuItem asChild>
                <Link href={inquiryHref}>Open the lead</Link>
              </DropdownMenuItem>
            ) : null}
            {items.payLater ? (
              <DropdownMenuItem onSelect={() => setDialog("pay-later")}>
                Reserve, pay later
              </DropdownMenuItem>
            ) : null}
            {items.noShow ? (
              <DropdownMenuItem onSelect={() => void run(() => markNoShowAction(trip.tripId))}>
                The guest didn&apos;t show
              </DropdownMenuItem>
            ) : null}
            {items.reopen ? (
              <DropdownMenuItem onSelect={() => void run(() => reopenTripAction(trip.tripId))}>
                Reopen the trip
              </DropdownMenuItem>
            ) : null}
            {items.lost || items.cancel ? <DropdownMenuSeparator /> : null}
            {items.lost ? (
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => setDialog("lost")}
              >
                Mark lost
              </DropdownMenuItem>
            ) : null}
            {items.cancel ? (
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => setDialog("cancel")}
              >
                Cancel the trip
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      {dialog === "lost" ? <LostDialog trip={trip} onClose={() => setDialog(null)} /> : null}
      {dialog === "cancel" ? <CancelDialog trip={trip} onClose={() => setDialog(null)} /> : null}
      {dialog === "pay-later" ? <PayLaterDialog trip={trip} onClose={() => setDialog(null)} /> : null}
      {dialog === "brought-by" ? <BroughtByDialog trip={trip} onClose={() => setDialog(null)} /> : null}
    </>
  );
}

function DialogButtons({
  onClose,
  busy,
  disabled,
  label,
  destructive,
}: {
  onClose: () => void;
  busy: boolean;
  disabled?: boolean;
  label: string;
  destructive?: boolean;
}) {
  return (
    <DialogFooter className="gap-2">
      <Button type="button" variant="glass" className="border-0" onClick={onClose} disabled={busy}>
        Go back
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

/** Close a trip that received nothing (rule 6.7): its dates are freed. */
function LostDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const [reason, setReason] = useState<LostReason>("NO_ANSWER");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() => markTripLostAction({ tripId: trip.tripId, reason, note }));
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Mark {trip.tripRef} lost</DialogTitle>
            <DialogDescription>
              Nothing was paid. The dates are freed and any open checkout is closed. You can reopen
              it later.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Why</Label>
            <Select value={reason} onValueChange={(v) => setReason(v as LostReason)}>
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOST_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {LOST_REASON_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="resize-none rounded-xl"
            placeholder="A note (optional)"
          />
          <DialogButtons onClose={onClose} busy={busy} label="Mark lost" destructive />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Cancel a trip that received money (rule 9.2). Nothing is refunded here:
 * refunds are their own step on each payment, and each owner's pay waits on
 * a decision (with a suggestion) until staff set it.
 */
function CancelDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const [reason, setReason] = useState<CancelReason>("GUEST");
  const [note, setNote] = useState("");
  const [notifyGuest, setNotifyGuest] = useState(true);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() =>
      cancelTripAction({ tripId: trip.tripId, reason, note, notifyGuest })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Cancel {trip.tripRef}</DialogTitle>
            <DialogDescription>
              {formatCents(trip.money.paidCents)} has been paid. Cancelling frees the dates; it
              doesn&apos;t refund anything. Refund from Payments, then decide each owner&apos;s pay.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Why</Label>
            <Select value={reason} onValueChange={(v) => setReason(v as CancelReason)}>
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CANCEL_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {CANCEL_REASON_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="resize-none rounded-xl"
            placeholder="A note (optional)"
          />
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={notifyGuest} onCheckedChange={(c) => setNotifyGuest(c === true)} />
            Email the guest that it&apos;s cancelled
          </label>
          <DialogButtons onClose={onClose} busy={busy} label="Cancel the trip" destructive />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Reserve without payment (rule 6.2): a logged decision with its reason. */
function PayLaterDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() => reserveWithoutPaymentAction({ tripId: trip.tripId, reason }));
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Reserve, pay later</DialogTitle>
            <DialogDescription>
              The trip is reserved now and the dates are held. The guest still owes the whole
              price; it isn&apos;t flagged as overdue.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            className="resize-none rounded-xl"
            placeholder="Why can this trip pay later?"
          />
          <DialogButtons onClose={onClose} busy={busy} disabled={!reason.trim()} label="Reserve it" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

const KOS_ITSELF = "kos";

/** Who brought the trip in: a broker, or KOS itself (no one). */
function BroughtByDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const [brokerId, setBrokerId] = useState(trip.broughtBy?.brokerId ?? KOS_ITSELF);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() =>
      setBroughtByAction({ tripId: trip.tripId, brokerId: brokerId === KOS_ITSELF ? null : brokerId })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Who brought it</DialogTitle>
            <DialogDescription>The broker who brought the guest to KOS, if anyone.</DialogDescription>
          </DialogHeader>
          <Select value={brokerId} onValueChange={setBrokerId}>
            <SelectTrigger className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={KOS_ITSELF}>KOS itself</SelectItem>
              {trip.pickers.brokers.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogButtons onClose={onClose} busy={busy} label="Save" />
        </form>
      </DialogContent>
    </Dialog>
  );
}
