"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import { DollarField, centsToInput, inputToCents } from "@/features/trips/components/trip-page/fields";
import { PAYMENT_METHOD_LABELS, REFUND_REASON_LABELS } from "@/features/trips/trip-presentation";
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
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { REFUND_REASONS, STRIPE_PAYMENT_METHODS, type RefundReason } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { getRefundSuggestionAction, refundPaymentAction } from "../../staff-payments.actions";

type Payment = TripPageVM["payments"][number];

/**
 * Give money back from one payment (rule 9.1). A card payment is refunded
 * through Stripe; money recorded by hand is marked as sent back (staff send
 * the Zelle themselves). "Lowers the price by" is the decision of how much
 * of it comes off what the trip costs; it starts at the suggestion, which
 * leaves the price alone for money paid twice.
 */
export function RefundDialog({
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
  const [amount, setAmount] = useState(centsToInput(payment.refundableCents));
  // The credit is the suggestion for the amount typed until staff change it (4.6).
  const [credit, setCredit] = useState("");
  const [creditEdited, setCreditEdited] = useState(false);
  const [suggestion, setSuggestion] = useState<
    { forCents: number; creditCents: number } | { forCents: number; error: string } | null
  >(null);
  const [reason, setReason] = useState<RefundReason>(
    trip.stage === "CANCELLED" ? "CANCELLATION" : "GOODWILL"
  );
  const [note, setNote] = useState("");
  const [notifyGuest, setNotifyGuest] = useState(true);
  const [busy, setBusy] = useState(false);
  const cents = inputToCents(amount);
  const suggested = suggestion !== null && suggestion.forCents === cents ? suggestion : null;
  const creditInput = creditEdited
    ? credit
    : suggested && "creditCents" in suggested
      ? centsToInput(suggested.creditCents)
      : "";
  // Nothing is refunded on a credit nobody decided: wait for the suggestion, or an entry.
  const creditReady = creditEdited || (suggested !== null && "creditCents" in suggested);
  const suggestionError = !creditEdited && suggested && "error" in suggested ? suggested.error : null;
  const creditCents = creditInput.trim() === "" ? 0 : inputToCents(creditInput);
  const viaStripe =
    payment.method !== null && (STRIPE_PAYMENT_METHODS as readonly string[]).includes(payment.method);

  // The suggested credit for the amount typed.
  useEffect(() => {
    if (cents === null || cents <= 0) return;
    let live = true;
    const t = setTimeout(() => {
      getRefundSuggestionAction({ paymentId: payment.id, amountCents: cents })
        .then((r) => {
          if (!live) return;
          setSuggestion(
            r.success
              ? { forCents: cents, creditCents: r.data.suggestedCreditCents }
              : { forCents: cents, error: r.error }
          );
        })
        .catch(() => {
          if (live) setSuggestion({ forCents: cents, error: "Couldn't work out the suggestion." });
        });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [cents, payment.id]);

  const valid =
    cents !== null &&
    cents > 0 &&
    cents <= payment.refundableCents &&
    creditReady &&
    creditCents !== null &&
    creditCents <= cents;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || cents === null || creditCents === null) return;
    setBusy(true);
    const r = await run(() =>
      refundPaymentAction(trip.tripId, {
        paymentId: payment.id,
        amountCents: cents,
        reason,
        note,
        creditCents,
        notifyGuest,
        idempotencyKey: key,
      })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              Refund from {payment.method ? PAYMENT_METHOD_LABELS[payment.method] : "the payment"} of{" "}
              {formatCents(payment.amountCents)}
            </DialogTitle>
            <DialogDescription>
              {viaStripe
                ? "Stripe sends it back to the card or bank it came from."
                : "Send the money back yourself, then record it here."}{" "}
              Up to {formatCents(payment.refundableCents)} can go back.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <DollarField
              label="Refund"
              value={amount}
              onChange={(v) => {
                setAmount(v);
                // A new amount has its own suggestion.
                setCreditEdited(false);
              }}
            />
            <div className="space-y-1.5">
              <Label>Why</Label>
              <Select value={reason} onValueChange={(v) => setReason(v as RefundReason)}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REFUND_REASONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {REFUND_REASON_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DollarField
            label="Lowers the price by"
            value={creditInput}
            onChange={(v) => {
              setCredit(v);
              setCreditEdited(true);
            }}
            placeholder={creditReady || suggestionError ? "0.00" : "Working it out"}
            hint="0 when the price stays as it was (money paid twice, or a refund outside the price)."
          />
          <div className="space-y-1.5">
            <Label>Note</Label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="resize-none rounded-xl"
              placeholder="Optional"
            />
          </div>
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={notifyGuest} onCheckedChange={(c) => setNotifyGuest(c === true)} />
            Email the guest that it&apos;s on its way
          </label>
          {cents !== null && cents > payment.refundableCents ? (
            <p className="text-xs text-destructive">
              Only {formatCents(payment.refundableCents)} of this payment can go back.
            </p>
          ) : null}
          {suggestionError ? (
            <p className="text-xs text-destructive">
              {suggestionError} Enter how much the price comes down, 0 if it stays.
            </p>
          ) : null}
          {creditCents !== null && cents !== null && creditCents > cents ? (
            <p className="text-xs text-destructive">The price can come down by at most the refund.</p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button type="button" variant="glass" className="border-0" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" className="rounded-full px-5" disabled={busy || !valid}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : `Refund ${cents ? formatCents(cents) : ""}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
