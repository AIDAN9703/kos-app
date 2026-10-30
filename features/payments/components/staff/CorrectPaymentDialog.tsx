"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import { PAYMENT_METHOD_LABELS } from "@/features/trips/trip-presentation";
import type { TripPageVM } from "@/features/trips/trip-page.types";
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
import { formatCents } from "@/shared/money/cents";
import { correctPaymentAction } from "../../staff-payments.actions";

type Payment = TripPageVM["payments"][number];

/**
 * A payment recorded by mistake (rule 4.5): it stops counting as received.
 * The payment itself stays in the history, with the correction under it.
 * Money that really came in and goes back is a refund instead.
 */
export function CorrectPaymentDialog({
  trip,
  payment,
  onClose,
}: {
  trip: TripPageVM;
  payment: Payment;
  onClose: () => void;
}) {
  const run = useTripRunner();
  const [key] = useState(() => crypto.randomUUID());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() =>
      correctPaymentAction(trip.tripId, { paymentId: payment.id, reason, idempotencyKey: key })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>
              Correct the {payment.method ? PAYMENT_METHOD_LABELS[payment.method] : ""} payment of{" "}
              {formatCents(payment.amountCents)}
            </DialogTitle>
            <DialogDescription>
              For a payment that never arrived, or was entered twice. It stops counting as paid and
              the guest isn&apos;t told. If the money did arrive and is going back, refund it
              instead.
            </DialogDescription>
          </DialogHeader>
          <Field label="What was wrong with it" htmlFor="correct-payment-reason" required>
            <Textarea
              id="correct-payment-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              className="resize-none"
              placeholder="Entered twice: the Zelle was one payment"
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="glass" size="pill" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              size="pill"
              disabled={busy || !reason.trim()}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Correct it"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
