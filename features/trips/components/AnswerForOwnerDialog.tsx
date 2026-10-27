"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import { confirmTripBoatAction } from "@/features/trips/trip.actions";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { Textarea } from "@/shared/components/ui/textarea";
import type { StaffAnswerVia, TripStage } from "@/shared/domain/values";

const VIA_OPTIONS: { value: StaffAnswerVia; label: string }[] = [
  { value: "PHONE", label: "By phone" },
  { value: "TEXT", label: "By text" },
];

/** The boat whose owner staff answer for. */
export interface AnswerForOwnerTarget {
  tripId: string;
  tripBoatId: string;
  stage: TripStage;
  /** The owner as staff say it (ownerShortName): "Harbor Line", "KOS fleet". */
  ownerLabel: string;
  /** "KOS-1051 · Lady Grey · Sat Nov 14". */
  detail: string;
}

/** What happens once every boat is ready: a quote still has to be paid first. */
function afterWords(stage: TripStage): string {
  return stage === "QUOTED"
    ? "Once it's paid, and every boat has its OK and a captain, the trip is confirmed and the guest is told."
    : "Once every boat has its OK and a captain, the trip is confirmed and the guest is told.";
}

/**
 * Answer for the owner (PORTALS 2.2): staff record the yes an owner gave by
 * phone or text (owner_answered_via), with an optional note (rule 6.3, 0091). One dialog for Needs you
 * and the owner face, so the job reads the same on both. Calls the trip
 * page's action through its runner (a TripRunnerProvider above it): warnings
 * asked about, a toast, the page refreshed.
 */
export function AnswerForOwnerDialog({
  target,
  open,
  onOpenChange,
  onDone,
}: {
  target: AnswerForOwnerTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: () => void;
}) {
  const run = useTripRunner();
  const [via, setVia] = useState<StaffAnswerVia>("PHONE");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() =>
      confirmTripBoatAction(target.tripId, { tripBoatId: target.tripBoatId, via, note })
    );
    setBusy(false);
    if (r.ok) {
      onOpenChange(false);
      onDone?.();
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Answer for {target.ownerLabel}</DialogTitle>
            <DialogDescription>
              {target.detail}. {afterWords(target.stage)}
            </DialogDescription>
          </DialogHeader>
          <SegmentedPills
            label={`How ${target.ownerLabel} said yes`}
            options={VIA_OPTIONS}
            value={via}
            onChange={setVia}
          />
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional): called Mike, he's in for Saturday"
            rows={3}
            maxLength={1000}
            className="resize-none rounded-xl"
          />
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="glass"
              className="border-0"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="rounded-full px-5 font-semibold"
              disabled={busy}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
