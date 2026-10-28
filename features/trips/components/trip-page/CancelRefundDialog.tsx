"use client";

import { useMemo, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { Loader2 } from "lucide-react";
import { ReasonChips } from "@/features/payments/components/staff/ReasonChips";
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
import { CANCEL_REASONS, type CancelReason } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { planRefund } from "@/shared/money/refund-split";
import { cancellationOwnerShareCents } from "@/shared/money/refunds";
import { cancelAndRefundAction } from "../../trip.actions";
import { CANCEL_REASON_LABELS, PAYMENT_METHOD_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { centsToInput, DollarField, inputToCents } from "./fields";
import { useTripRunner } from "./TripRunner";

/**
 * Cancel and refund (PORTALS 6.1 j): one dialog. Why (a closed choice), one
 * refund amount (everything paid, to start), split across the payments the
 * way the server will split it (planRefund: card first, newest first). Card
 * parts go back through Stripe. A Zelle or cash part is sent by staff: tick
 * it once it's sent and it's recorded; otherwise the cancellation says it's
 * still to send. An admin decides each owner's pay here too, starting from
 * their share of what was kept (rule 9.3), so no Decide step follows.
 */
export function CancelRefundDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const [key] = useState(() => crypto.randomUUID());
  const everything = trip.refundables
    .filter((p) => !p.blocked)
    .reduce((sum, p) => sum + p.refundableCents, 0);
  const [reason, setReason] = useState<CancelReason>("GUEST");
  const [amount, setAmount] = useState(centsToInput(everything));
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState("");
  const [notifyGuest, setNotifyGuest] = useState(true);
  // Tell the owner (PORTALS 10.1 row 17): owner.trip_cancelled to each owner who knew of it.
  const [notifyOwners, setNotifyOwners] = useState(true);
  const ownerBoats = trip.boats.filter((b) => b.removedAt === null && !b.ownerIsHouse);
  const [busy, setBusy] = useState(false);
  const cents = amount.trim() === "" ? 0 : inputToCents(amount);
  const canRefund = trip.viewer.canRefund;
  const refundCents = canRefund ? Math.max(0, cents ?? 0) : 0;

  // Each owner's pay: their share of what was kept, until staff type their own.
  const total = trip.totalBeforeCreditsCents;
  const owners =
    trip.viewer.canSetOwnerPay && total !== null
      ? trip.boats.filter((b) => !b.ownerIsHouse && b.ownerPayCents !== null)
      : [];
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const suggested = (ownerPayCents: number) =>
    cancellationOwnerShareCents({
      ownerPayCents,
      totalBeforeCreditsCents: total ?? 0,
      keptCents: Math.max(0, trip.money.paidCents - refundCents),
    });
  const ownerPay = owners.map((b) => {
    const value = typed[b.tripBoatId] ?? centsToInput(suggested(b.ownerPayCents ?? 0));
    return { boat: b, value, cents: value.trim() === "" ? null : inputToCents(value) };
  });

  const plan = useMemo(
    () =>
      planRefund({
        amountCents: canRefund ? Math.max(0, cents ?? 0) : 0,
        reason: "CANCELLATION",
        paidCents: trip.money.paidCents,
        totalCents: trip.money.totalCents,
        payments: trip.refundables,
      }),
    [canRefund, cents, trip.money.paidCents, trip.money.totalCents, trip.refundables]
  );
  const blocked = trip.refundables.filter((p) => p.blocked && p.refundableCents > 0);
  const payment = (id: string) => trip.payments.find((p) => p.id === id);
  const valid =
    cents !== null && plan.unplacedCents === 0 && ownerPay.every((o) => o.cents !== null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    const r = await run(() =>
      cancelAndRefundAction({
        tripId: trip.tripId,
        reason,
        note,
        notifyGuest,
        notifyOwners: ownerBoats.length > 0 && notifyOwners,
        refundCents: canRefund ? (cents ?? 0) : 0,
        sentPaymentIds: [...sent],
        ownerPay: ownerPay.map((o) => ({
          tripBoatId: o.boat.tripBoatId,
          ownerPayCents: o.cents ?? 0,
        })),
        idempotencyKey: key,
      })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl sm:max-w-lg">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Cancel and refund {trip.tripRef}</DialogTitle>
            <DialogDescription>
              {formatCents(trip.money.paidCents)} paid. Cancelling frees the dates and closes any
              payment link.
            </DialogDescription>
          </DialogHeader>

          <Field label="Why">
            <ReasonChips
              label="Why"
              options={CANCEL_REASONS}
              labels={CANCEL_REASON_LABELS}
              value={reason}
              onChange={setReason}
            />
          </Field>

          {canRefund ? (
            <div className="space-y-3">
              <DollarField
                id="cancel-refund-amount"
                label="Refund"
                value={amount}
                onChange={setAmount}
                hint={
                  <span className="flex flex-wrap gap-x-3">
                    <button
                      type="button"
                      className="font-medium text-primary-strong hover:underline"
                      onClick={() => setAmount(centsToInput(everything))}
                    >
                      Everything, {formatCents(everything)}
                    </button>
                    <button
                      type="button"
                      className="font-medium text-primary-strong hover:underline"
                      onClick={() => setAmount("0")}
                    >
                      Nothing
                    </button>
                  </span>
                }
              />
              {plan.parts.length > 0 ? (
                <ul className="divide-y divide-glass-border rounded-xl bg-glass-inset text-sm">
                  {plan.parts.map((part) => {
                    const p = payment(part.paymentId);
                    const method = p?.method ? PAYMENT_METHOD_LABELS[p.method] : "Payment";
                    const day = p?.receivedAt
                      ? formatInTimeZone(p.receivedAt, trip.timezone, "MMM d")
                      : null;
                    return (
                      <li
                        key={part.paymentId}
                        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-3.5 py-2.5"
                      >
                        <span className="min-w-0">
                          <span className="font-medium">
                            {[method, day].filter(Boolean).join(" · ")}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {part.viaStripe
                              ? "Back through Stripe"
                              : `You send it back by ${method}`}
                          </span>
                        </span>
                        <span className="flex items-center gap-3">
                          {!part.viaStripe ? (
                            <label className="flex items-center gap-2 text-xs text-muted-foreground">
                              <Checkbox
                                checked={sent.has(part.paymentId)}
                                onCheckedChange={(c) =>
                                  setSent((all) => {
                                    const next = new Set(all);
                                    if (c === true) next.add(part.paymentId);
                                    else next.delete(part.paymentId);
                                    return next;
                                  })
                                }
                              />
                              Sent already
                            </label>
                          ) : null}
                          <span className="font-semibold tabular-nums">
                            {formatCents(part.amountCents)}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {plan.unplacedCents > 0 ? (
                <p className="text-xs text-destructive">
                  Up to {formatCents(plan.refundableCents)} can go back from this trip&apos;s
                  payments.
                </p>
              ) : null}
              {blocked.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {formatCents(blocked.reduce((s, p) => s + p.refundableCents, 0))} can&apos;t go
                  back from here (a dispute is open, or the card payment isn&apos;t linked to
                  Stripe): refund it in the Stripe Dashboard.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="rounded-xl bg-glass-inset px-3 py-2.5 text-sm text-muted-foreground">
              Refunds need an admin. The trip is cancelled with everything kept.
            </p>
          )}

          {ownerPay.length > 0 ? (
            <div className="space-y-4">
              {ownerPay.map(({ boat, value }) => (
                <DollarField
                  key={boat.tripBoatId}
                  id={`cancel-owner-pay-${boat.tripBoatId}`}
                  label={`${boat.ownerLabel}'s pay · ${boat.boatName}`}
                  value={value}
                  onChange={(v) => setTyped((all) => ({ ...all, [boat.tripBoatId]: v }))}
                  hint={`Their share of what was kept. Was ${formatCents(boat.ownerPayCents ?? 0)}.`}
                />
              ))}
            </div>
          ) : null}

          <Field label="Note" htmlFor="cancel-note" optional>
            <Textarea
              id="cancel-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="resize-none"
              placeholder="Their flight was cancelled"
            />
          </Field>
          <div className="flex flex-col gap-3">
            <label className="flex items-center gap-2.5 text-sm">
              <Checkbox checked={notifyGuest} onCheckedChange={(c) => setNotifyGuest(c === true)} />
              Tell the guest
            </label>
            {ownerBoats.length > 0 ? (
              <label className="flex items-center gap-2.5 text-sm">
                <Checkbox
                  checked={notifyOwners}
                  onCheckedChange={(c) => setNotifyOwners(c === true)}
                />
                {ownerBoats.length === 1 ? `Tell ${ownerBoats[0].ownerLabel}` : "Tell the owners"}
              </label>
            ) : null}
          </div>

          {/* "Go back", not "Cancel", beside the Cancel trip button. */}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="glass"
              className="border-0"
              onClick={onClose}
              disabled={busy}
            >
              Go back
            </Button>
            <Button
              type="submit"
              variant="destructive"
              className="rounded-full px-5 font-semibold"
              disabled={busy || !valid}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Cancel trip"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
