"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { releaseOwnerPayAction } from "../owner-payouts.actions";

/** One trip boat's direct deposit, waiting for a super admin's Release. */
export interface ReleaseTarget {
  tripBoatId: string;
  ownerName: string;
  /** "KOS-1036 · Lady Grey, ended Wed, Nov 4" */
  tripLabel: string;
  /** What goes to their bank: owner pay less what's already there. */
  amountCents: number;
  bankLast4: string | null;
}

/**
 * Release (B37): the one dialog that lets an owner's direct deposit go out
 * (Money's To release, Today's Needs you, the owner face). The daily run
 * sends it the next morning. A super admin's (payout:manage); the server
 * checks the trip is over, nothing holds it and their bank is approved.
 */
export function ReleasePayButton({
  target,
  className,
}: {
  target: ReleaseTarget;
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const bank = target.bankLast4 ? `their bank •••${target.bankLast4}` : "their bank";

  function release() {
    startTransition(async () => {
      const result = await releaseOwnerPayAction({ tripBoatId: target.tripBoatId });
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        router.refresh();
        return;
      }
      toast({ title: `Released ${target.ownerName}'s pay`, description: result.message });
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        size="pill"
        className={className}
      >
        Release
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Release {formatCentsAsCurrency(target.amountCents)} to {target.ownerName}?
            </DialogTitle>
            <DialogDescription>
              {target.tripLabel}. It goes to {bank} on the next morning&apos;s run, by direct
              deposit.
            </DialogDescription>
          </DialogHeader>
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
            <Button type="button" size="pill" onClick={release} disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Release
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
