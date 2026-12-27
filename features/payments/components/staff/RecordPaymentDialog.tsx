"use client";

import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import {
  DollarField,
  centsToInput,
  inputToCents,
} from "@/features/trips/components/trip-page/fields";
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
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { atLocalMinutes, teamToday, TEAM_TIMEZONE } from "@/shared/domain/local-time";
import {
  MANUAL_PAYMENT_METHODS,
  isMarketplace,
  type ManualPaymentMethod,
} from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { PAYMENT_METHOD_LABELS } from "@/shared/money/method-words";
import { recordManualPaymentAction } from "../../staff-payments.actions";

/** Where a reference number lives for each method. */
const REFERENCE_HINTS: Partial<Record<ManualPaymentMethod, string>> = {
  ZELLE: "Zelle confirmation",
  CHECK: "Check number",
  WIRE: "Wire reference",
  MARKETPLACE: "Payout reference",
};

/** An example reference for each method, as the placeholder. */
const REFERENCE_EXAMPLES: Partial<Record<ManualPaymentMethod, string>> = {
  ZELLE: "7K3M9QX2",
  CHECK: "1042",
  WIRE: "WT 48213",
  MARKETPLACE: "Payout 48213",
};

/**
 * Money that came in off the app (rule 4.5): Zelle, cash, a check, a wire or
 * a marketplace payout. The guest gets a receipt; enough of it reserves the
 * trip. The form's one-time key stops a double click recording it twice.
 *
 * While a bank payment is clearing the guest has already paid (KOS-1054): the
 * form says so, offers no "the balance" shortcut, counts the bank payment in
 * what's left, and the use case asks once more before it records.
 */
export function RecordPaymentDialog({
  trip,
  onOpenChange,
}: {
  trip: TripPageVM;
  onOpenChange: (open: boolean) => void;
}) {
  const run = useTripRunner();
  const m = trip.money;
  const [key] = useState(() => crypto.randomUUID());
  const [method, setMethod] = useState<ManualPaymentMethod>(
    isMarketplace(trip.source) ? "MARKETPLACE" : "ZELLE"
  );
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(() => teamToday(new Date()));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cents = inputToCents(amount);
  const notYet = day > teamToday(new Date());
  // What's still needed to reserve: the deposit before the due date, the whole price from it (8.1).
  const depositLeft = Math.max(0, m.requiredToReserveCents - m.paidCents);
  const clearing = m.clearingCents;
  const left = m.balanceCents - clearing - (cents ?? 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (cents === null || cents <= 0 || !day || notYet) return;
    setBusy(true);
    const r = await run((ack) =>
      recordManualPaymentAction(trip.tripId, {
        tripId: trip.tripId,
        amountCents: cents,
        method,
        // The day staff pick, at noon on the team's clock, as Financials counts money in.
        receivedAt: atLocalMinutes(day, 12 * 60, TEAM_TIMEZONE),
        reference,
        note,
        idempotencyKey: key,
        acknowledgeWarnings: ack,
      })
    );
    setBusy(false);
    if (r.ok) onOpenChange(false);
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Record a payment</DialogTitle>
            <DialogDescription>
              Money that came in outside the app. Card payments arrive through the guest&apos;s trip
              page on their own.
            </DialogDescription>
          </DialogHeader>
          {clearing > 0 ? (
            <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-xs font-medium text-warning">
              <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
              <span>
                A bank payment of {formatCents(clearing)} is still clearing on this trip. Don&apos;t
                record the same money again.
              </span>
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Method" htmlFor="record-payment-method">
              <Select value={method} onValueChange={(v) => setMethod(v as ManualPaymentMethod)}>
                <SelectTrigger id="record-payment-method">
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
            </Field>
            <Field
              label="Received on"
              htmlFor="record-payment-day"
              error={notYet ? "That day hasn't happened yet" : undefined}
            >
              <DatePicker
                id="record-payment-day"
                value={day}
                onChange={setDay}
                max={teamToday(new Date())}
                invalid={notYet}
              />
            </Field>
          </div>
          {/* The amounts it's likely to be, under the field so a typo's error doesn't hide them. */}
          <div className="space-y-1.5">
            <DollarField
              id="record-payment-amount"
              label="Amount"
              value={amount}
              onChange={setAmount}
            />
            {m.balanceCents > 0 && clearing === 0 ? (
              <div className="flex flex-wrap gap-x-3 text-xs">
                <button
                  type="button"
                  className="font-medium text-primary-strong hover:underline"
                  onClick={() => setAmount(centsToInput(m.balanceCents))}
                >
                  The balance, {formatCents(m.balanceCents)}
                </button>
                {depositLeft > 0 && depositLeft < m.balanceCents ? (
                  <button
                    type="button"
                    className="font-medium text-primary-strong hover:underline"
                    onClick={() => setAmount(centsToInput(depositLeft))}
                  >
                    The deposit, {formatCents(depositLeft)}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <Field
            label={REFERENCE_HINTS[method] ?? "Reference"}
            htmlFor="record-payment-reference"
            optional
          >
            <Input
              id="record-payment-reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder={REFERENCE_EXAMPLES[method] ?? "Receipt 0012"}
            />
          </Field>
          <Field label="Note" htmlFor="record-payment-note" optional>
            <Textarea
              id="record-payment-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="resize-none"
              placeholder="Sent by the guest's assistant"
            />
          </Field>
          <div className="flex items-baseline justify-between rounded-xl bg-glass-inset px-3 py-2 text-sm">
            <span className="text-muted-foreground">
              {left < 0
                ? clearing > 0
                  ? "More than the balance, with the bank payment, by"
                  : "More than the balance by"
                : clearing > 0
                  ? "Left to pay after this and the bank payment"
                  : "Left to pay after this"}
            </span>
            <span className="font-semibold tabular-nums">{formatCents(Math.abs(left))}</span>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="glass"
              size="pill"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="pill"
              disabled={busy || cents === null || cents <= 0 || !day || notYet}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Record payment"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
