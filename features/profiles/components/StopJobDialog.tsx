"use client";

import { useState } from "react";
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
import { endJobAction } from "@/features/users/promote-user.actions";
import type { Job } from "../end-job.validation";
import {
  stopJobDescription,
  stopJobLabel,
  stopJobTitle,
  stopJobWarning,
  type UpcomingJob,
} from "../upcoming-jobs";

interface StopJobDialogProps {
  userId: string;
  name: string;
  job: Job;
  /** The trips they'd come off, from the person page (listUpcomingJobBoats → upcomingJobsFrom). */
  jobs: readonly UpcomingJob[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * ⋯ Stop being a captain / Stop being crew: what stopping does, the upcoming
 * trips they'd be taken off, and the red button. Saving takes them off those
 * trips, sets their profile inactive and removes the role (endJobAction);
 * the toast names the trips the save really changed, which may differ from
 * this list if someone changed a trip meanwhile.
 */
export function StopJobDialog({ userId, name, job, jobs, open, onOpenChange }: StopJobDialogProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const warning = stopJobWarning(job, jobs);

  const stop = async () => {
    setBusy(true);
    const result = await endJobAction(userId, job);
    setBusy(false);
    if (result.success) {
      toast({ title: result.message ?? "Done" });
      onOpenChange(false);
    } else {
      toast({ title: "That didn't work", description: result.error, variant: "destructive" });
    }
    // Either way the page re-reads their trips and roles.
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{stopJobTitle(job, name)}</DialogTitle>
          <DialogDescription>{stopJobDescription(job)}</DialogDescription>
        </DialogHeader>
        {warning ? (
          <div className="space-y-3">
            <p className="text-sm text-foreground">{warning}</p>
            <ul className="divide-y divide-glass-border border-y border-glass-border">
              {jobs.map((j) => (
                <li key={j.tripBoatId} className="flex items-baseline gap-3 py-2.5 text-sm">
                  <span className="shrink-0 font-semibold text-foreground">{j.ref}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {j.boatName}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{j.day}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="glass" size="pill" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" size="pill" disabled={busy} onClick={() => void stop()}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {stopJobLabel(job)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
