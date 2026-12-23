"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cancelScheduledCampaign } from "@/features/marketing/marketing.actions";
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

/**
 * Cancel schedule: asks first, stays busy while the email service answers, and the service
 * decides. One already going out is refused, with its reason in a toast, and the page reads
 * itself again either way.
 */
export function CancelScheduleButton({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  async function cancel() {
    setCancelling(true);
    const result = await cancelScheduledCampaign(campaignId).catch(() => null);
    setCancelling(false);
    setConfirming(false);
    toast(
      result?.success
        ? { title: result.message ?? "Schedule cancelled" }
        : {
            title: "Schedule not cancelled",
            description: result?.error ?? "Couldn't reach the server. Try again.",
            variant: "destructive",
          }
    );
    router.refresh();
  }

  return (
    <>
      <Button variant="glass" size="pill" onClick={() => setConfirming(true)}>
        Cancel schedule
      </Button>
      <Dialog open={confirming} onOpenChange={(o) => !cancelling && setConfirming(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel schedule?</DialogTitle>
            <DialogDescription>
              The campaign will not be sent. It returns to your drafts.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="glass"
              size="pill"
              disabled={cancelling}
              onClick={() => setConfirming(false)}
            >
              Keep schedule
            </Button>
            <Button size="pill" disabled={cancelling} onClick={() => void cancel()}>
              {cancelling ? "Cancelling…" : "Cancel schedule"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
