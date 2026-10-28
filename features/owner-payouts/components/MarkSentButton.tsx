"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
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
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { markRefundSentAction } from "@/features/money/money.actions";
import { PAYOUT_METHOD_LABELS, zelleLabel } from "@/features/owner-accounts/owner-accounts.constants";
import { recordOwnerZellePayoutAction } from "../owner-payouts.actions";

/** Owner pay sent by hand: a Zelle, or paid another way (before the app tracked payouts). */
export interface OwnerSentTarget {
  kind?: "owner";
  ownerAccountId: string;
  ownerName: string;
  tripBoatId: string;
  /** "KOS-1036 · Lady Grey, ended Wed, Nov 4" */
  tripLabel: string;
  zelleContact: string | null;
  /** What's left to send: the amount it starts with. */
  amountCents: number;
}

/** A guest's refund paid back by hand (the cancel saved it as pending). */
export interface RefundSentTarget {
  kind: "refund";
  refundId: string;
  guestName: string;
  tripLabel: string;
  /** "Zelle", "cash", "check" */
  method: string;
  amountCents: number;
}

export type MarkSentTarget = OwnerSentTarget | RefundSentTarget;

const METHODS = ["ZELLE", "OUTSIDE_APP"] as const;
type Method = (typeof METHODS)[number];

/**
 * Mark sent: the one Zelle dialog (Money's To pay, Today's Needs you, the
 * owner face). After sending money by hand in the bank's app, staff record
 * it with the day and the confirmation number.
 * - Owner pay: records the payout (recordOwnerZellePayoutAction), by Zelle or
 *   paid another way, and unless unticked emails the owner (owner.paid).
 * - A guest's refund: the pending refund becomes sent (markRefundSentAction)
 *   at its own amount, and unless unticked the guest is emailed.
 */
export function MarkSentButton({
  target,
  className,
  label = "Mark sent",
}: {
  target: MarkSentTarget;
  className?: string;
  label?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    amount: "",
    paidOn: "",
    reference: "",
    method: "ZELLE" as Method,
    notify: true,
  });
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const refund = target.kind === "refund";
  const who = refund ? target.guestName : target.ownerName;

  function openDialog() {
    setForm({
      amount: (target.amountCents / 100).toFixed(2),
      paidOn: format(new Date(), "yyyy-MM-dd"),
      reference: "",
      method: "ZELLE",
      notify: true,
    });
    setErrors({});
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result =
        target.kind === "refund"
          ? await markRefundSentAction({
              refundId: target.refundId,
              sentOn: form.paidOn,
              reference: form.reference,
              notifyGuest: form.notify,
            })
          : await recordOwnerZellePayoutAction(target.ownerAccountId, {
              tripBoatId: target.tripBoatId,
              amountDollars: form.amount,
              method: form.method,
              paidOn: form.paidOn,
              reference: form.reference,
              notifyOwner: form.notify,
            });
      if (!result.success) {
        if (result.fieldErrors) {
          setErrors(
            target.kind === "refund" && result.fieldErrors.sentOn
              ? { ...result.fieldErrors, paidOn: result.fieldErrors.sentOn }
              : result.fieldErrors
          );
          return;
        }
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        router.refresh();
        return;
      }
      toast({ title: refund ? `Marked the refund to ${who} sent` : `Marked sent to ${who}` });
      setOpen(false);
      router.refresh();
    });
  }

  const amountError = (errors.amountDollars ?? errors.amountCents)?.[0];
  const how = refund
    ? `Send it back by ${target.method} first.`
    : `${target.zelleContact ? `Their Zelle: ${zelleLabel(target.zelleContact)}.` : "No Zelle on file for them."} Send it in your bank's app first.`;

  return (
    <>
      <Button
        type="button"
        aria-haspopup="dialog"
        onClick={openDialog}
        className={cn("h-10 rounded-full px-5 font-semibold", className)}
      >
        {label}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <form className="grid grid-cols-1 gap-4" onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>{refund ? `Mark the refund to ${who} sent` : `Mark sent to ${who}`}</DialogTitle>
              <DialogDescription>
                {target.tripLabel}. {how}
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {refund ? null : (
                <div className="grid grid-cols-1 gap-1.5 text-sm sm:col-span-2">
                  <span className="text-muted-foreground">How it was paid</span>
                  <div className="flex flex-wrap gap-2">
                    {METHODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={form.method === m}
                        onClick={() => setForm({ ...form, method: m, notify: m === "ZELLE" })}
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
              )}
              <label className="grid grid-cols-1 gap-1.5 text-sm">
                <span className="text-muted-foreground">Amount ($)</span>
                {refund ? (
                  <span className="flex h-9 items-center text-base font-semibold tabular-nums text-foreground">
                    {formatCentsAsCurrency(target.amountCents)}
                  </span>
                ) : (
                  <Input
                    inputMode="decimal"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    aria-invalid={amountError ? true : undefined}
                    className="tabular-nums"
                  />
                )}
                {amountError ? <span className="text-xs text-destructive">{amountError}</span> : null}
              </label>
              <label className="grid grid-cols-1 gap-1.5 text-sm">
                <span className="text-muted-foreground">Sent on</span>
                <Input
                  type="date"
                  value={form.paidOn}
                  onChange={(e) => setForm({ ...form, paidOn: e.target.value })}
                  aria-invalid={errors.paidOn ? true : undefined}
                />
                {errors.paidOn ? <span className="text-xs text-destructive">{errors.paidOn[0]}</span> : null}
              </label>
              <label className="grid grid-cols-1 gap-1.5 text-sm sm:col-span-2">
                <span className="text-muted-foreground">Confirmation number (optional)</span>
                <Input
                  value={form.reference}
                  onChange={(e) => setForm({ ...form, reference: e.target.value })}
                  maxLength={120}
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-muted-foreground sm:col-span-2">
                <Checkbox checked={form.notify} onCheckedChange={(c) => setForm({ ...form, notify: c === true })} />
                Email {who} that it&apos;s on its way
              </label>
            </div>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="glass"
                className="border-0"
                onClick={() => setOpen(false)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button type="submit" className="rounded-full font-semibold" disabled={pending}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : null}
                Mark sent
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
