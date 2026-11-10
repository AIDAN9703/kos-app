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
import { approveOwnerPayoutDetailsAction } from "../owner-payouts.actions";

/**
 * Approve (B39): a super admin approves an owner's new or changed Zelle or
 * bank, after checking it with them, before anything is paid to it. It sends
 * what it showed (`seen`): if the details changed since, nothing is approved.
 */
export function ApprovePayoutButton({
  ownerAccountId,
  ownerName,
  waiting,
  seen,
  className,
}: {
  ownerAccountId: string;
  ownerName: string;
  /** What waits, one line each: "Zelle sam.r@example.com (was sam@example.com)". */
  waiting: string[];
  seen: { zelleContact: string | null; bankLast4: string | null };
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);

  function approve() {
    startTransition(async () => {
      const result = await approveOwnerPayoutDetailsAction(ownerAccountId, { seen });
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        router.refresh();
        return;
      }
      toast({ title: `Approved ${ownerName}'s payout details`, description: result.message });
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
        Approve
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve {ownerName}&apos;s payout details?</DialogTitle>
            <DialogDescription>
              Call them on a number you already have and check these are theirs. Changed payout
              details are a common scam.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-1 text-sm font-medium text-foreground">
            {waiting.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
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
            <Button type="button" size="pill" onClick={approve} disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Approve
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
