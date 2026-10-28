"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { SegmentedPills } from "@/shared/admin/filters";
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
import { Input } from "@/shared/components/ui/input";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { markRefundSentAction } from "@/features/money/money.actions";
import {
  PAYOUT_METHOD_LABELS,
  zelleLabel,
} from "@/features/owner-accounts/owner-accounts.constants";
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
  const id = useId();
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
          <form className="grid grid-cols-1 gap-5" onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>
                {refund ? `Mark the refund to ${who} sent` : `Mark sent to ${who}`}
              </DialogTitle>
              <DialogDescription>
                {target.tripLabel}. {how}
              </DialogDescription>
            </DialogHeader>
            {refund ? null : (
              <Field label="How it was paid">
                <SegmentedPills<Method>
                  label="How it was paid"
                  value={form.method}
                  onChange={(m) => setForm({ ...form, method: m, notify: m === "ZELLE" })}
                  options={METHODS.map((m) => ({ value: m, label: PAYOUT_METHOD_LABELS[m] }))}
                  className="self-start"
                />
              </Field>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                label="Amount"
                htmlFor={refund ? undefined : `${id}-amount`}
                error={amountError}
              >
                {refund ? (
                  <p className="flex h-10 items-center text-base font-semibold tabular-nums text-foreground">
                    {formatCentsAsCurrency(target.amountCents)}
                  </p>
                ) : (
                  <MoneyInput
                    id={`${id}-amount`}
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    aria-invalid={amountError ? true : undefined}
                  />
                )}
              </Field>
              <Field label="Sent on" htmlFor={`${id}-on`} error={errors.paidOn?.[0]}>
                <Input
                  id={`${id}-on`}
                  type="date"
                  value={form.paidOn}
                  onChange={(e) => setForm({ ...form, paidOn: e.target.value })}
                  aria-invalid={errors.paidOn ? true : undefined}
                />
              </Field>
              <Field
                label="Confirmation number"
                htmlFor={`${id}-reference`}
                optional
                error={errors.reference?.[0]}
                className="sm:col-span-2"
              >
                <Input
                  id={`${id}-reference`}
                  value={form.reference}
                  onChange={(e) => setForm({ ...form, reference: e.target.value })}
                  maxLength={120}
                />
              </Field>
            </div>
            <label className="flex items-center gap-2.5 text-sm text-foreground">
              <Checkbox
                checked={form.notify}
                onCheckedChange={(c) => setForm({ ...form, notify: c === true })}
              />
              Email {who} that it&apos;s on its way
            </label>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="glass"
                size="pill"
                onClick={() => setOpen(false)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button type="submit" size="pill" disabled={pending}>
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
