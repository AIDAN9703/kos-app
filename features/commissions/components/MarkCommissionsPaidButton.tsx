"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import { zelleLabel } from "@/features/owner-accounts/owner-accounts.constants";
import { Button } from "@/shared/components/ui/button";
import { DatePicker } from "@/shared/components/ui/date-picker";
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
import { useToast } from "@/shared/lib/hooks/use-toast";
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
export function MarkCommissionsPaidButton({
  target,
  className,
}: {
  target: MarkPaidTarget;
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ paidOn: "", reference: "" });
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const id = useId();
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
      toast({
        title: `Marked ${formatCentsAsCurrency(target.amountCents)} paid to ${target.brokerName}`,
      });
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        size="pill"
        aria-haspopup="dialog"
        onClick={openDialog}
        className={className}
      >
        {target.label}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        {/* The default width, as Mark sent's: two fields side by side keep "Confirmation number
            optional" on one line. */}
        <DialogContent>
          <form className="grid grid-cols-1 gap-5" onSubmit={submit}>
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
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                label={payroll ? "Paid on" : "Sent on"}
                htmlFor={`${id}-on`}
                error={errors.paidOn?.[0]}
              >
                <DatePicker
                  id={`${id}-on`}
                  value={form.paidOn || null}
                  onChange={(paidOn) => setForm({ ...form, paidOn })}
                  invalid={Boolean(errors.paidOn)}
                />
              </Field>
              <Field
                label={payroll ? "Reference" : "Confirmation number"}
                htmlFor={`${id}-reference`}
                optional
                error={errors.reference?.[0]}
              >
                <Input
                  id={`${id}-reference`}
                  value={form.reference}
                  onChange={(e) => setForm({ ...form, reference: e.target.value })}
                  aria-invalid={errors.reference ? true : undefined}
                  maxLength={120}
                />
              </Field>
            </div>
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
                {target.label}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
