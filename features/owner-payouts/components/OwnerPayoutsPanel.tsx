"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Loader2, Smartphone } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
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
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { cn, formatDate } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import {
  autoPayoutDate,
  PAYOUT_METHOD_LABELS,
  zelleLabel,
} from "@/features/owner-accounts/owner-accounts.constants";
import type {
  AdminOwnerPayouts,
  TripBoatRef,
} from "@/features/owner-accounts/owner-accounts.types";
import type { PayoutHold } from "@/shared/money";
import { recordOwnerZellePayoutAction, voidOwnerPayoutAction } from "../owner-payouts.actions";
import type { OwnerPayoutSetup, PayoutLine, PayoutRecord } from "../payout.types";

const money = (cents: number) => formatCentsAsCurrency(cents);
const tripDate = (ref: { startsAt: Date; timezone: string }) =>
  formatBoatLocal(ref.startsAt, ref.timezone, "EEE, MMM d, yyyy");

/** Why a line's pay waits, in the team's words. */
const HOLD_WORDS: Record<PayoutHold, string> = {
  DISPUTE_OPEN: "A chargeback is open. The pay waits until it's settled.",
  CANCELLED_AWAITING_DECISION: "The trip was cancelled. Set the owner's pay on the trip page.",
  DROPPED_AWAITING_DECISION:
    "The boat was dropped from the trip. Set the owner's pay on the trip page.",
  REFUNDED_BEFORE_TRIP:
    "The guest was refunded before the trip. Cancel the trip, or set the owner's pay on the trip page.",
  NOT_BOOKED: "The trip isn't booked.",
};

const STATUS: Record<PayoutRecord["status"], { label: string; className: string }> = {
  PAID: { label: "Paid", className: "bg-success-soft text-success ring-success/25" },
  HELD: { label: "Held", className: "bg-info-soft text-info ring-info/25" },
  PENDING: { label: "Sending", className: "bg-info-soft text-info ring-info/25" },
  FAILED: {
    label: "Failed",
    className: "bg-destructive-soft text-destructive ring-destructive/25",
  },
  REVERSED: {
    label: "Pulled back",
    className: "bg-glass-inset text-muted-foreground ring-glass-border",
  },
};
const NEUTRAL_CHIP = "bg-glass-inset text-muted-foreground ring-glass-border";
const HISTORY_SHOWN = 8;
const chip =
  "rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset whitespace-nowrap";

/** Not on its way to the owner yet: what a recorded payout can cover. */
const leftToPay = (l: PayoutLine) => Math.max(0, l.position.uncoveredCents);

function TripLabel({ ref_, fallback }: { ref_: TripBoatRef | undefined; fallback: string }) {
  if (!ref_) return <span className="text-muted-foreground">{fallback}</span>;
  return (
    <>
      <Link
        href={`/admin/trips/${ref_.tripId}`}
        className="font-medium text-foreground hover:underline"
      >
        {ref_.boatName}
      </Link>
      <span className="text-muted-foreground"> · {ref_.tripRef}</span>
    </>
  );
}

/**
 * Paying an owner, per trip boat: what's due now that the trips are over,
 * what waits on a decision, what's ahead, then every payout so far.
 * Direct deposit owners are paid by the daily run (each row says when); for
 * everyone else the team sends Zelle and records it here. A payout recorded
 * by mistake is voided with a correcting row: the history keeps both.
 * KOS fleet (the house account) isn't paid out: its panel shows the
 * history only, and says how to pay a boat's real owner.
 */
export function OwnerPayoutsPanel({
  accountId,
  ownerName,
  isHouse,
  setup,
  payouts,
}: {
  accountId: string;
  ownerName: string;
  isHouse: boolean;
  setup: OwnerPayoutSetup;
  payouts: AdminOwnerPayouts;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [recordFor, setRecordFor] = useState<PayoutLine | null>(null);
  const [form, setForm] = useState({
    amount: "",
    paidOn: "",
    reference: "",
    method: "ZELLE" as "ZELLE" | "OUTSIDE_APP",
    notify: true,
  });
  const [formErrors, setFormErrors] = useState<Record<string, string[] | undefined>>({});
  const [voiding, setVoiding] = useState<PayoutRecord | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const now = new Date();
  const refs = payouts.tripBoats;
  const ended = (l: PayoutLine) => l.endsAt.getTime() <= now.getTime();
  // KOS fleet isn't paid out (recordOwnerPayout refuses it), so its boats' lines aren't listed.
  const lines = isHouse ? [] : payouts.lines;
  const due = lines.filter(
    (l) => ended(l) && l.hold === null && (l.position.unpaidCents > 0 || l.position.heldCents > 0)
  );
  const waiting = lines.filter((l) => l.hold !== null && l.hold !== "NOT_BOOKED");
  const upcoming = lines.filter((l) => !ended(l) && l.hold === null);
  const history = showAll ? payouts.history : payouts.history.slice(0, HISTORY_SHOWN);

  const paidAutomatically = !isHouse && setup.payoutMethod === "STRIPE" && setup.stripeReady;
  const fromBefore = paidAutomatically && due.some((l) => !l.autoPaid);
  const note = isHouse
    ? "KOS fleet isn't paid out. To pay a boat's real owner, set them up and move the boat to them (filed under the wrong owner), then record it on their page."
    : paidAutomatically
      ? `Paid by direct deposit: when the guest pays, the owner's share moves to their Stripe account and is held; it goes to their bank the day after the trip.${
          fromBefore
            ? " Trips that ended before they set it up aren't sent automatically: record how you paid those."
            : ""
        }`
      : setup.stripeReady
        ? `${ownerName} chose Zelle: send it from the bank app, then record it here.`
        : `Once ${ownerName} sets up direct deposit in their owner portal, they're paid automatically. Until then, send Zelle and record it here.`;

  function run<T>(
    work: () => Promise<ActionResponse<T>>,
    done?: () => void,
    onFields?: (f: Record<string, string[]>) => void
  ) {
    startTransition(async () => {
      const result = await work();
      if (!result.success) {
        if (result.fieldErrors && onFields) {
          onFields(result.fieldErrors);
          return;
        }
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        router.refresh();
        return;
      }
      toast({ title: result.message ?? "Done" });
      done?.();
      router.refresh();
    });
  }

  function openRecord(line: PayoutLine) {
    setForm({
      amount: (leftToPay(line) / 100).toFixed(2),
      paidOn: format(new Date(), "yyyy-MM-dd"),
      reference: "",
      method: "ZELLE",
      notify: true,
    });
    setFormErrors({});
    setRecordFor(line);
  }

  const voidable = (p: PayoutRecord) =>
    p.status === "PAID" &&
    (p.method === "ZELLE" || p.method === "OUTSIDE_APP") &&
    p.voidsPayoutId === null &&
    p.voidedBy === null;

  return (
    <GlassPanel
      title="Payouts"
      aside={
        isHouse ? null : (
          <span className="text-xs text-muted-foreground">
            {setup.payoutMethod
              ? setup.payoutMethod === "ZELLE"
                ? "Paid by Zelle"
                : "Paid by direct deposit"
              : "No payout method yet"}
          </span>
        )
      }
    >
      {isHouse ? null : due.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing to pay right now.</p>
      ) : (
        <ul className="-mx-5 divide-y divide-glass-border border-y border-glass-border">
          {due.map((line) => {
            const ref = refs[line.tripBoatId];
            const left = leftToPay(line);
            return (
              <li key={line.tripBoatId} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate">
                    <TripLabel ref_={ref} fallback={line.boatName} />
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {tripDate(line)} · owed {money(line.position.owedCents)}
                    {line.position.paidCents !== 0
                      ? `, paid ${money(line.position.paidCents)}`
                      : ""}
                    {line.position.heldCents > 0
                      ? `, ${money(line.position.heldCents)} held in their Stripe`
                      : ""}
                    {line.position.pendingCents > 0
                      ? `, ${money(line.position.pendingCents)} on its way`
                      : ""}
                  </p>
                </div>
                {line.autoPaid ? (
                  <p className="text-xs whitespace-nowrap text-muted-foreground">
                    {line.position.pendingCents > 0
                      ? "Sending now"
                      : `Direct deposit ${formatBoatLocal(
                          autoPayoutDate(line.endsAt, line.timezone, now),
                          line.timezone,
                          "EEE, MMM d"
                        )}`}
                  </p>
                ) : left > 0 ? (
                  <Button
                    variant="glass"
                    className="h-9 gap-1.5 border-0 px-4"
                    disabled={pending}
                    onClick={() => openRecord(line)}
                  >
                    <Smartphone className="size-4" />
                    Record payout
                  </Button>
                ) : (
                  <p className="text-xs whitespace-nowrap text-muted-foreground">On its way</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {waiting.length > 0 ? (
        <div className="grid gap-2">
          <p className="text-xs font-medium text-muted-foreground">Waiting on a decision</p>
          <ul className="-mx-5 divide-y divide-glass-border border-y border-glass-border">
            {waiting.map((line) => (
              <li key={line.tripBoatId} className="grid gap-0.5 px-5 py-3 text-sm">
                <p className="truncate">
                  <TripLabel ref_={refs[line.tripBoatId]} fallback={line.boatName} />
                  <span className="text-muted-foreground"> · {tripDate(line)}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {line.hold ? HOLD_WORDS[line.hold] : null}
                  {line.suggestedAfterCancelCents !== null
                    ? ` The app suggests ${money(line.suggestedAfterCancelCents)}.`
                    : ""}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {upcoming.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          {upcoming.length} {upcoming.length === 1 ? "trip" : "trips"} ahead
          {payouts.upcomingUnpaidCents > 0
            ? `, ${money(payouts.upcomingUnpaidCents)} to pay once they're over`
            : ""}
          {payouts.upcomingHeldCents > 0
            ? ` (${money(payouts.upcomingHeldCents)} already held in their Stripe)`
            : ""}
          .
        </p>
      ) : null}
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}

      {payouts.history.length > 0 ? (
        <div className="grid gap-2">
          <p className="text-xs font-medium text-muted-foreground">History</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <tbody className="divide-y divide-glass-border">
                {history.map((p) => {
                  const net =
                    p.status === "REVERSED" ? p.amountCents : p.amountCents - p.reversedCents;
                  return (
                    <tr key={p.id}>
                      <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatDate(p.paidAt ?? p.createdAt)}
                      </td>
                      <td className="py-2 pr-3">
                        <span className="block truncate">
                          <TripLabel ref_={refs[p.tripBoatId]} fallback="A trip" />
                        </span>
                        {p.reference ? (
                          <span className="block text-xs text-muted-foreground">{p.reference}</span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 text-right font-medium text-foreground tabular-nums">
                        {money(net)}
                        {p.reversedCents > 0 && p.status !== "REVERSED" ? (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {money(p.reversedCents)} pulled back
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground">
                        {PAYOUT_METHOD_LABELS[p.method]}
                      </td>
                      <td className="py-2 pr-3">
                        {p.voidsPayoutId !== null ? (
                          <span className={cn(chip, NEUTRAL_CHIP)}>Correction</span>
                        ) : p.voidedBy !== null ? (
                          <span className={cn(chip, NEUTRAL_CHIP)}>Voided</span>
                        ) : (
                          <span className={cn(chip, STATUS[p.status].className)}>
                            {STATUS[p.status].label}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        {voidable(p) ? (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => {
                              setVoidReason("");
                              setVoidError(null);
                              setVoiding(p);
                            }}
                            className="text-xs font-semibold text-muted-foreground hover:text-destructive disabled:opacity-50"
                          >
                            Void
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {payouts.history.length > HISTORY_SHOWN ? (
            <button
              type="button"
              onClick={() => setShowAll(!showAll)}
              className="justify-self-start text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              {showAll ? "Show fewer" : `Show all ${payouts.history.length}`}
            </button>
          ) : null}
        </div>
      ) : null}

      <Dialog open={recordFor !== null} onOpenChange={(o) => !o && setRecordFor(null)}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!recordFor) return;
              run(
                () =>
                  recordOwnerZellePayoutAction(accountId, {
                    tripBoatId: recordFor.tripBoatId,
                    amountDollars: form.amount,
                    method: form.method,
                    paidOn: form.paidOn,
                    reference: form.reference,
                    notifyOwner: form.notify,
                  }),
                () => setRecordFor(null),
                setFormErrors
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>Record a payout</DialogTitle>
              <DialogDescription>
                {recordFor
                  ? `${refs[recordFor.tripBoatId]?.tripRef ?? recordFor.tripRef} · ${recordFor.boatName}, ${tripDate(recordFor)}.`
                  : null}{" "}
                {setup.zelleContact
                  ? `Their Zelle: ${zelleLabel(setup.zelleContact)}.`
                  : "No Zelle on file for them."}{" "}
                Send it in your bank&apos;s app first, then record it here.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5 text-sm sm:col-span-2">
                <span className="text-muted-foreground">How it was paid</span>
                <div className="flex gap-2">
                  {(["ZELLE", "OUTSIDE_APP"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() =>
                        setForm({ ...form, method: m, notify: m === "ZELLE" })
                      }
                      className={cn(
                        "h-9 rounded-full px-4 text-sm font-medium transition-colors",
                        form.method === m
                          ? "bg-foreground/15 text-foreground"
                          : "bg-glass-inset text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {PAYOUT_METHOD_LABELS[m]}
                    </button>
                  ))}
                </div>
              </div>
              <label className="grid gap-1.5 text-sm">
                <span className="text-muted-foreground">Amount ($)</span>
                <Input
                  id="payout-amount"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
                {formErrors.amountDollars || formErrors.amountCents ? (
                  <span className="text-xs text-destructive">
                    {(formErrors.amountDollars ?? formErrors.amountCents)?.[0]}
                  </span>
                ) : null}
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-muted-foreground">Sent on</span>
                <Input
                  id="payout-date"
                  type="date"
                  value={form.paidOn}
                  onChange={(e) => setForm({ ...form, paidOn: e.target.value })}
                />
                {formErrors.paidOn ? (
                  <span className="text-xs text-destructive">{formErrors.paidOn[0]}</span>
                ) : null}
              </label>
              <label className="grid gap-1.5 text-sm sm:col-span-2">
                <span className="text-muted-foreground">Confirmation number (optional)</span>
                <Input
                  id="payout-reference"
                  value={form.reference}
                  onChange={(e) => setForm({ ...form, reference: e.target.value })}
                  maxLength={120}
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-muted-foreground sm:col-span-2">
                <Checkbox
                  id="payout-notify"
                  checked={form.notify}
                  onCheckedChange={(c) => setForm({ ...form, notify: c === true })}
                />
                Email {ownerName} that it&apos;s on its way (untick for payments made long ago)
              </label>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="glass"
                className="border-0"
                onClick={() => setRecordFor(null)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button type="submit" className="rounded-full" disabled={pending}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : null}
                Record payout
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={voiding !== null} onOpenChange={(o) => !o && setVoiding(null)}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!voiding) return;
              run(
                () => voidOwnerPayoutAction({ payoutId: voiding.id, reason: voidReason }),
                () => setVoiding(null),
                (f) => setVoidError(f.reason?.[0] ?? "Check the reason.")
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>Void this payout?</DialogTitle>
              <DialogDescription>
                {voiding
                  ? `${money(voiding.amountCents)} by ${PAYOUT_METHOD_LABELS[voiding.method]}, recorded ${formatDate(voiding.paidAt ?? voiding.createdAt)}.`
                  : null}{" "}
                A correcting row takes it back. Nothing is deleted, so the history shows both, and
                the trip shows as owed again.
              </DialogDescription>
            </DialogHeader>
            <label className="grid gap-1.5 text-sm">
              <span className="text-muted-foreground">Why</span>
              <Textarea
                id="void-reason"
                rows={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Recorded twice, wrong trip, the Zelle bounced…"
                maxLength={500}
              />
              {voidError ? <span className="text-xs text-destructive">{voidError}</span> : null}
            </label>
            <DialogFooter>
              <Button
                type="button"
                variant="glass"
                className="border-0"
                onClick={() => setVoiding(null)}
                disabled={pending}
              >
                Keep it
              </Button>
              <Button
                type="submit"
                variant="destructive"
                className="rounded-full"
                disabled={pending}
              >
                {pending ? <Loader2 className="size-4 animate-spin" /> : null}
                Void payout
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </GlassPanel>
  );
}
