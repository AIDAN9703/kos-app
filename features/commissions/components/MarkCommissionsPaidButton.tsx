"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import { zelleLabel } from "@/features/owner-accounts/owner-accounts.constants";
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
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { markCommissionsPaidAction } from "../commissions.actions";

/** What the dialog pays: one broker's payable commissions. */
export interface MarkPaidTarget {
  brokerId: string;
  brokerName: string;
  /** Outside brokers by Zelle, team brokers through payroll. */
  via: "ZELLE" | "PAYROLL";
  commissionIds: string[];
  amountCents: number;
  /** "KOS-1042, KOS-1044" */
  tripRefs: string[];
  zelleContact: string | null;
  /** The button's words: "Mark paid", "Mark October paid". */
  label: string;
  /** Payroll's reference when staff give none: "Payroll October 2026". */
  defaultReference: string | null;
}

/**
 * Mark paid: after sending a broker's commission by Zelle, or running it
 * through payroll, staff record it here with the day and a reference. It pays
 * exactly the commissions listed, at what each comes to now.
 */
export function MarkCommissionsPaidButton({ target, className }: { target: MarkPaidTarget; className?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ paidOn: "", reference: "" });
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const payroll = target.via === "PAYROLL";

  function openDialog() {
    setForm({ paidOn: format(new Date(), "yyyy-MM-dd"), reference: target.defaultReference ?? "" });
    setErrors({});
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result = await markCommissionsPaidAction({
        brokerId: target.brokerId,
        commissionIds: target.commissionIds,
        paidOn: form.paidOn,
        reference: form.reference,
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
      toast({ title: `Marked ${formatCentsAsCurrency(target.amountCents)} paid to ${target.brokerName}` });
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        aria-haspopup="dialog"
        onClick={openDialog}
        className={cn("h-10 rounded-full px-5 font-semibold", className)}
      >
        {target.label}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <form className="grid grid-cols-1 gap-4" onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>
                {target.label} · {target.brokerName}
              </DialogTitle>
              <DialogDescription>
                {formatCentsAsCurrency(target.amountCents)} for {target.tripRefs.join(", ")}.{" "}
                {payroll
                  ? "Through payroll."
                  : target.zelleContact
                    ? `Their Zelle: ${zelleLabel(target.zelleContact)}. Send it in your bank's app first.`
                    : "No Zelle on file for them. Send it in your bank's app first."}
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="grid grid-cols-1 gap-1.5 text-sm">
                <span className="text-muted-foreground">{payroll ? "Paid on" : "Sent on"}</span>
                <Input
                  type="date"
                  value={form.paidOn}
                  onChange={(e) => setForm({ ...form, paidOn: e.target.value })}
                  aria-invalid={errors.paidOn ? true : undefined}
                />
                {errors.paidOn ? <span className="text-xs text-destructive">{errors.paidOn[0]}</span> : null}
              </label>
              <label className="grid grid-cols-1 gap-1.5 text-sm">
                <span className="text-muted-foreground">
                  {payroll ? "Reference (optional)" : "Confirmation number (optional)"}
                </span>
                <Input
                  value={form.reference}
                  onChange={(e) => setForm({ ...form, reference: e.target.value })}
                  maxLength={120}
                />
                {errors.reference ? <span className="text-xs text-destructive">{errors.reference[0]}</span> : null}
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
                {target.label}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
