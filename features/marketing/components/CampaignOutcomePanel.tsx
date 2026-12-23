"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { GlassPanel } from "@/shared/admin/components/glass";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { CampaignSender } from "@/features/marketing/domain/campaign-words";
import type { Campaign } from "@/features/marketing/marketing.types";
import { cancelScheduledCampaign } from "@/features/marketing/marketing.actions";
import { outcomeLine, scheduleConfirmed, scheduleNote, senderLine } from "./screen-words";

/**
 * A sent or scheduled campaign's line over the form: when it went or goes,
 * to how many and which list, who sent or scheduled it, and for a schedule,
 * Cancel schedule. Cancelling asks first ("Cancel the schedule? It goes back
 * to a draft."), stays busy while the email service answers, and the service
 * decides: one already going out is refused, with its reason in a toast. A
 * schedule the email service never confirmed has no Cancel schedule: its
 * line says to check before sending a copy (scheduleNote).
 */
export function CampaignOutcomePanel({
  campaign,
  recipients,
  listName,
  sentBy,
}: {
  campaign: Campaign;
  recipients: number;
  listName: string;
  sentBy: CampaignSender | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const by = senderLine(sentBy);
  const note = scheduleNote(campaign);

  async function cancel() {
    setCancelling(true);
    const result = await cancelScheduledCampaign(campaign.id).catch(() => null);
    setCancelling(false);
    setConfirming(false);
    toast(
      result?.success
        ? { title: result.message ?? "Schedule cancelled. It's a draft again." }
        : {
            title: "Not cancelled",
            description: result?.error ?? "Couldn't reach the server. Try again.",
            variant: "destructive",
          }
    );
    router.refresh();
  }

  return (
    <GlassPanel className="sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm text-foreground">{outcomeLine(campaign, recipients, listName)}</p>
        {by ? <p className="text-[13px] text-muted-foreground">{by}</p> : null}
        {note ? <p className="text-[13px] text-muted-foreground">{note}</p> : null}
      </div>
      {scheduleConfirmed(campaign) && (
        <Button
          variant="glass"
          size="pill"
          className="self-start sm:self-auto"
          onClick={() => setConfirming(true)}
        >
          Cancel schedule
        </Button>
      )}

      <Dialog open={confirming} onOpenChange={(o) => !cancelling && setConfirming(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel the schedule?</DialogTitle>
            <DialogDescription>It goes back to a draft.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="glass"
              size="pill"
              disabled={cancelling}
              onClick={() => setConfirming(false)}
            >
              Keep it
            </Button>
            <Button size="pill" disabled={cancelling} onClick={() => void cancel()}>
              {cancelling ? "Cancelling…" : "Cancel schedule"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </GlassPanel>
  );
}
