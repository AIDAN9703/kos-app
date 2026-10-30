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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Field } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { REFUND_REASONS, type RefundReason } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { classifyRefundAction } from "../../staff-payments.actions";

type Refund = TripPageVM["payments"][number]["refunds"][number];

/**
 * Decide a refund made in the Stripe Dashboard (4.6): does it lower the
 * price, and by how much? It came in with the suggestion already applied;
 * saving clears "to review".
 */
export function ClassifyRefundDialog({
  trip,
  refund,
  onClose,
}: {
  trip: TripPageVM;
  refund: Refund;
  onClose: () => void;
}) {
  const run = useTripRunner();
  const [credit, setCredit] = useState(centsToInput(refund.creditCents));
  const [reason, setReason] = useState<RefundReason>(refund.reason);
  const [busy, setBusy] = useState(false);
  const creditCents = credit.trim() === "" ? 0 : inputToCents(credit);
  const valid = creditCents !== null && creditCents <= refund.amountCents;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || creditCents === null) return;
    setBusy(true);
    const r = await run(() =>
      classifyRefundAction(trip.tripId, { refundId: refund.id, creditCents, reason })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>The refund of {formatCents(refund.amountCents)}</DialogTitle>
            <DialogDescription>
              It was made in Stripe. Say why, and how much of it comes off the trip&apos;s price:
              nothing when the guest had paid twice.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Why" htmlFor="classify-refund-reason">
              <Select value={reason} onValueChange={(v) => setReason(v as RefundReason)}>
                <SelectTrigger id="classify-refund-reason">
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
            </Field>
            <DollarField
              id="classify-refund-credit"
              label="Lowers the price by"
              value={credit}
              onChange={setCredit}
            />
          </div>
          {!valid && creditCents !== null ? (
            <p className="text-xs text-destructive">
              The price can come down by at most the refund.
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="glass" size="pill" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" size="pill" disabled={busy || !valid}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
