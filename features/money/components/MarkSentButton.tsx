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
import { zelleLabel } from "@/features/owner-accounts/owner-accounts.constants";
import { recordOwnerZellePayoutAction } from "@/features/owner-payouts/owner-payouts.actions";

/** What the dialog says about the Zelle it records. */
export interface MarkSentTarget {
  ownerAccountId: string;
  ownerName: string;
  tripBoatId: string;
  /** "KOS-1036 · Lady Grey, ended Wed, Nov 4" */
  tripLabel: string;
  zelleContact: string | null;
  amountCents: number;
}

/**
 * Mark sent: after sending the owner's pay by Zelle in the bank's app, staff
 * record it here, with the date and the confirmation number. It records the
 * payout the owner page records (recordOwnerZellePayoutAction) and, unless
 * unticked, emails the owner that it's on its way (owner.paid).
 */
export function MarkSentButton({ target, className }: { target: MarkSentTarget; className?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ amount: "", paidOn: "", reference: "", notify: true });
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});

  function openDialog() {
    setForm({
      amount: (target.amountCents / 100).toFixed(2),
      paidOn: format(new Date(), "yyyy-MM-dd"),
      reference: "",
      notify: true,
    });
    setErrors({});
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result = await recordOwnerZellePayoutAction(target.ownerAccountId, {
        tripBoatId: target.tripBoatId,
        amountDollars: form.amount,
        method: "ZELLE",
        paidOn: form.paidOn,
        reference: form.reference,
        notifyOwner: form.notify,
      });
      if (!result.success) {
        if (result.fieldErrors) {
          setErrors(result.fieldErrors);
          return;
        }
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        router.refresh();
        return;
      }
      toast({ title: `Marked sent to ${target.ownerName}` });
      setOpen(false);
      router.refresh();
    });
  }

  const amountError = (errors.amountDollars ?? errors.amountCents)?.[0];

  return (
    <>
      <Button
        type="button"
        aria-haspopup="dialog"
        onClick={openDialog}
        className={cn("h-10 rounded-full px-5 font-semibold", className)}
      >
        Mark sent
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <form className="grid grid-cols-1 gap-4" onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>Mark sent to {target.ownerName}</DialogTitle>
              <DialogDescription>
                {target.tripLabel}.{" "}
                {target.zelleContact
                  ? `Their Zelle: ${zelleLabel(target.zelleContact)}.`
                  : "No Zelle on file for them."}{" "}
                Send it in your bank&apos;s app first.
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="grid grid-cols-1 gap-1.5 text-sm">
                <span className="text-muted-foreground">Amount ($)</span>
                <Input
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  aria-invalid={amountError ? true : undefined}
                  className="tabular-nums"
                />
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
                Email {target.ownerName} that it&apos;s on its way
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
