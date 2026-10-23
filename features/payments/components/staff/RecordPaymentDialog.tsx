"use client";

import { useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { Loader2 } from "lucide-react";
import { useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import { DollarField, centsToInput, inputToCents } from "@/features/trips/components/trip-page/fields";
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
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { atLocalMinutes } from "@/shared/domain/local-time";
import { MANUAL_PAYMENT_METHODS, type ManualPaymentMethod } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { recordManualPaymentAction } from "../../staff-payments.actions";

/** Where a reference number lives for each method. */
const REFERENCE_HINTS: Partial<Record<ManualPaymentMethod, string>> = {
  ZELLE: "Zelle confirmation",
  CHECK: "Check number",
  WIRE: "Wire reference",
  MARKETPLACE: "Payout reference",
};

/**
 * Money that came in off the app (rule 4.5): Zelle, cash, a check, a wire or
 * a marketplace payout. The guest gets a receipt; enough of it reserves the
 * trip. The form's one-time key stops a double click recording it twice.
 */
export function RecordPaymentDialog({
  trip,
  open,
  onOpenChange,
}: {
  trip: TripPageVM;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const run = useTripRunner();
  const m = trip.money;
  const [key] = useState(() => crypto.randomUUID());
  const [method, setMethod] = useState<ManualPaymentMethod>(
    trip.channel === "BOATSETTER" || trip.channel === "GETMYBOAT" ? "MARKETPLACE" : "ZELLE"
  );
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(() => formatInTimeZone(new Date(), trip.timezone, "yyyy-MM-dd"));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cents = inputToCents(amount);
  // What's still needed to reserve: the deposit before the due date, the whole price from it (8.1).
  const depositLeft = Math.max(0, m.requiredToReserveCents - m.paidCents);
  const left = m.balanceCents - (cents ?? 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (cents === null || cents <= 0 || !day) return;
    setBusy(true);
    const r = await run(() =>
      recordManualPaymentAction(trip.tripId, {
        tripId: trip.tripId,
        amountCents: cents,
        method,
        // The day staff type, at noon where the trip is: the date is what matters.
        receivedAt: atLocalMinutes(day, 12 * 60, trip.timezone),
        reference,
        note,
        idempotencyKey: key,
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
            <DialogTitle>Record a payment</DialogTitle>
            <DialogDescription>
              Money that came in outside the app. Card and bank payments arrive through the
              guest&apos;s trip page on their own.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Method</Label>
              <Select value={method} onValueChange={(v) => setMethod(v as ManualPaymentMethod)}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MANUAL_PAYMENT_METHODS.map((pm) => (
                    <SelectItem key={pm} value={pm}>
                      {PAYMENT_METHOD_LABELS[pm]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Received on</Label>
              <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="h-10" />
            </div>
          </div>
          <div className="space-y-2">
            <DollarField label="Amount" value={amount} onChange={setAmount} />
            <div className="flex flex-wrap gap-2">
              {m.balanceCents > 0 ? (
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  className="h-7 border-0 px-3 text-xs"
                  onClick={() => setAmount(centsToInput(m.balanceCents))}
                >
                  The balance, {formatCents(m.balanceCents)}
                </Button>
              ) : null}
              {depositLeft > 0 && depositLeft < m.balanceCents ? (
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  className="h-7 border-0 px-3 text-xs"
                  onClick={() => setAmount(centsToInput(depositLeft))}
                >
                  The deposit, {formatCents(depositLeft)}
                </Button>
              ) : null}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{REFERENCE_HINTS[method] ?? "Reference"}</Label>
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Optional"
            />
          </div>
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
          <div className="flex items-baseline justify-between rounded-xl bg-glass-inset px-3 py-2 text-sm">
            <span className="text-muted-foreground">
              {left < 0 ? "More than the balance by" : "Left to pay after this"}
            </span>
            <span className="font-semibold tabular-nums">{formatCents(Math.abs(left))}</span>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="glass"
              className="border-0"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="rounded-full px-5"
              disabled={busy || cents === null || cents <= 0 || !day}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Record payment"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
