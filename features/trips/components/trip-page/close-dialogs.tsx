"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Field } from "@/shared/components/ui/field";
import { Textarea } from "@/shared/components/ui/textarea";
import { LOST_REASONS, type LostReason } from "@/shared/domain/values";
import { ReasonChips } from "@/features/payments/components/staff/ReasonChips";
import { markTripLostAction, reserveWithoutPaymentAction } from "../../trip.actions";
import { LOST_REASON_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { useTripEditing } from "./TripEditing";
import { useTripRunner } from "./TripRunner";

/** The ⋯ menu's dialogs that close a trip or change how it's paid, and Move or refund. */

function Footer({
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

/** Close a trip that received nothing (rule 6.7): its dates are freed. */
export function LostDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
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
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Mark {trip.tripRef} lost</DialogTitle>
            <DialogDescription>
              Nothing was paid. The dates are freed and any open checkout is closed. You can reopen
              it later.
            </DialogDescription>
          </DialogHeader>
          <Field label="Why">
            <ReasonChips
              label="Why"
              options={LOST_REASONS}
              labels={LOST_REASON_LABELS}
              value={reason}
              onChange={setReason}
            />
          </Field>
          <Field label="Note" htmlFor="lost-note" optional>
            <Textarea
              id="lost-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="resize-none"
              placeholder="Three calls and a text, no reply"
            />
          </Field>
          <Footer onClose={onClose} busy={busy} label="Mark lost" destructive />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Reserve with pay later (rule 6.2): a logged decision with its reason. */
export function PayLaterDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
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
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Reserve with pay later</DialogTitle>
            <DialogDescription>
              The trip is reserved now and the dates are held. The guest still owes the whole price;
              it isn&apos;t flagged as overdue.
            </DialogDescription>
          </DialogHeader>
          <Field label="Why it can pay later" htmlFor="pay-later-reason" required>
            <Textarea
              id="pay-later-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              className="resize-none"
              placeholder="Repeat client, pays by invoice after the trip"
            />
          </Field>
          <Footer onClose={onClose} busy={busy} disabled={!reason.trim()} label="Reserve it" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Paid, but the dates were taken meanwhile: move the trip to a time or boat
 * that's free (in Trip details), or cancel it and give the money back.
 */
export function MoveOrRefundDialog({
  trip,
  onClose,
  onCancelAndRefund,
}: {
  trip: TripPageVM;
  onClose: () => void;
  onCancelAndRefund: () => void;
}) {
  const { showDetails } = useTripEditing();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move or refund</DialogTitle>
          <DialogDescription>
            {trip.customer.name || "The guest"} paid, but the dates were taken before the trip was
            reserved. Move it to a time or boat that&apos;s free, or cancel it and give the money
            back.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          {trip.viewer.canCancelPaid ? (
            <Button
              type="button"
              variant="glass"
              className="border-0"
              onClick={() => {
                onClose();
                onCancelAndRefund();
              }}
            >
              Cancel and refund
            </Button>
          ) : null}
          <Button
            type="button"
            className="rounded-full px-5 font-semibold"
            onClick={() => {
              onClose();
              showDetails();
            }}
          >
            Move it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
