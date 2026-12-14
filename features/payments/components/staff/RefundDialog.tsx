"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import {
  DollarField,
  centsToInput,
  inputToCents,
} from "@/features/trips/components/trip-page/fields";
import { REFUND_REASON_LABELS } from "@/features/trips/trip-presentation";
import type { TripPageVM } from "@/features/trips/trip-page.types";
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
import { Field } from "@/shared/components/ui/field";
import { Textarea } from "@/shared/components/ui/textarea";
import { REFUND_REASONS, type RefundReason } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { paymentMethodWords } from "@/shared/money/method-words";
import { viaStripe } from "@/shared/money/refund-split";
import { refundPaymentAction } from "../../staff-payments.actions";
import { ReasonChips } from "./ReasonChips";

type Payment = TripPageVM["payments"][number];

/** What each reason does to the price, said under the chips (refundCreditCents, rule 9.1). */
const PRICE_WORDS: Record<RefundReason, string> = {
  CANCELLATION: "The price comes down by the refund.",
  GOODWILL: "The price comes down by the refund.",
  PRICE_CHANGE: "The price comes down by the refund.",
  DUPLICATE: "The price stays: the guest paid twice.",
  MISTAKE: "The price stays: the money was taken by mistake.",
  OTHER: "The price comes down by the refund.",
};

/**
 * Give money back from one payment (rule 9.1), from its ⋯ on the money card.
 * A card payment is refunded through Stripe; money paid by hand is marked as
 * sent back (staff send the Zelle themselves). Why it's given is a closed
 * choice, and it decides how much of it lowers the price: the server works
 * that out (refundCreditCents), less anything the guest overpaid.
 * Cancelling a trip refunds from the Cancel and refund dialog instead.
 */
export function RefundDialog({
  trip,
  payment,
  amountCents,
  reason: firstReason,
  onClose,
}: {
  trip: TripPageVM;
  payment: Payment;
  /** Where the amount starts; left out, everything this payment can give back. */
  amountCents?: number;
  reason?: RefundReason;
  onClose: () => void;
}) {
  const run = useTripRunner();
  const [key] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(
    centsToInput(Math.min(amountCents ?? payment.refundableCents, payment.refundableCents))
  );
  const [reason, setReason] = useState<RefundReason>(
    firstReason ?? (trip.stage === "CANCELLED" ? "CANCELLATION" : "GOODWILL")
  );
  const [note, setNote] = useState("");
  const [notifyGuest, setNotifyGuest] = useState(true);
  const [busy, setBusy] = useState(false);
  const cents = inputToCents(amount);
  const stripe = viaStripe(payment.method);
  const valid = cents !== null && cents > 0 && cents <= payment.refundableCents;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || cents === null) return;
    setBusy(true);
    const r = await run(() =>
      refundPaymentAction(trip.tripId, {
        paymentId: payment.id,
        amountCents: cents,
        reason,
        note,
        notifyGuest,
        idempotencyKey: key,
      })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>
              Refund from the {payment.method ? paymentMethodWords(payment.method) : ""} payment of{" "}
              {formatCents(payment.amountCents)}
            </DialogTitle>
            <DialogDescription>
              {stripe
                ? "Stripe sends it back to the card or bank it came from."
                : "Send the money back yourself, then record it here."}{" "}
              Up to {formatCents(payment.refundableCents)} can go back.
            </DialogDescription>
          </DialogHeader>
          <DollarField id="refund-amount" label="Refund" value={amount} onChange={setAmount} />
          <Field label="Why" hint={PRICE_WORDS[reason]}>
            <ReasonChips
              label="Why"
              options={REFUND_REASONS}
              labels={REFUND_REASON_LABELS}
              value={reason}
              onChange={setReason}
            />
          </Field>
          <Field label="Note" htmlFor="refund-note" optional>
            <Textarea
              id="refund-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="resize-none"
              placeholder="Their flight was cancelled"
            />
          </Field>
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={notifyGuest} onCheckedChange={(c) => setNotifyGuest(c === true)} />
            Tell the guest
          </label>
          {cents !== null && cents > payment.refundableCents ? (
            <p className="text-xs text-destructive">
              Only {formatCents(payment.refundableCents)} of this payment can go back.
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="glass" size="pill" onClick={onClose} disabled={busy}>
              Go back
            </Button>
            <Button type="submit" variant="destructive" size="pill" disabled={busy || !valid}>
              {busy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                `Refund ${cents ? formatCents(cents) : ""}`
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
