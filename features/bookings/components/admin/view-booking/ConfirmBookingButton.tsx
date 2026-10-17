"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, Loader2 } from "lucide-react";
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
import { confirmBookingAction } from "@/features/bookings/actions/deal.actions";

/**
 * The booking's next step once it's booked: a guest's payment only tells
 * them it was received, so the team confirms here, which emails the guest
 * their confirmation.
 */
export function ConfirmBookingButton({
  bookingId,
  customerName,
  customerEmail,
}: {
  bookingId: string;
  customerName: string | null;
  customerEmail: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const result = await confirmBookingAction(bookingId);
      if (result.success) {
        setOpen(false);
        toast({ title: result.message ?? "Confirmed" });
        router.refresh();
      } else {
        toast({ title: "Couldn't confirm", description: result.error, variant: "destructive" });
      }
    });
  }

  return (
    <>
      <Button
        size="sm"
        className="h-9 shrink-0 gap-1.5 rounded-full px-4"
        onClick={() => setOpen(true)}
        disabled={pending}
      >
        <BadgeCheck className="h-3.5 w-3.5" />
        Confirm booking
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm this booking?</DialogTitle>
            <DialogDescription>
              {customerEmail
                ? `${customerName || "The guest"} gets their confirmation email at ${customerEmail}.`
                : "There's no email on this booking, so it's marked confirmed without one."}{" "}
              Their payment email only said it was received and that the team would confirm.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="glass"
              className="border-0"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Not yet
            </Button>
            <Button className="rounded-full" onClick={confirm} disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Confirm and email the guest
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
