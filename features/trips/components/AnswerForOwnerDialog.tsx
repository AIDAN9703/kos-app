"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { ReasonChips } from "@/features/payments/components/staff/ReasonChips";
import { useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import {
  blocksByDefault,
  declineBlockKind,
  DECLINE_REASON_STAFF,
} from "@/features/trips/domain/owner-ask";
import { answerForOwnerAction } from "@/features/trips/trip.actions";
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
import { Field } from "@/shared/components/ui/field";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { Textarea } from "@/shared/components/ui/textarea";
import {
  OWNER_DECLINE_REASONS,
  type OwnerDeclineReason,
  type StaffAnswerVia,
  type TripStage,
} from "@/shared/domain/values";

const VIA_OPTIONS: { value: StaffAnswerVia; label: string }[] = [
  { value: "PHONE", label: "By phone" },
  { value: "TEXT", label: "By text" },
];

const ANSWER_OPTIONS: { value: "YES" | "NO"; label: string }[] = [
  { value: "YES", label: "Yes" },
  { value: "NO", label: "No" },
];

/** The boat whose owner staff answer for. */
export interface AnswerForOwnerTarget {
  tripId: string;
  tripBoatId: string;
  stage: TripStage;
  /** The owner as staff say it (ownerShortName): "Harbor Line", "KOS fleet". */
  ownerLabel: string;
  /** KOS fleet has no one to say no: only its OK is recorded. */
  fleet?: boolean;
  /** "KOS-1051 · Lady Grey · Sat Nov 14". */
  detail: string;
}

/** What a yes does next: on a Requested trip the quote goes to the guest. */
function yesWords(stage: TripStage): string {
  if (stage === "REQUESTED") return "On a yes, the guest gets the quote and the hold starts.";
  if (stage === "QUOTED")
    return "Once it's paid, and every boat has its OK and a captain, the trip is confirmed.";
  return "Once every boat has its OK and a captain, the trip is confirmed.";
}

/**
 * Answer for the owner (PORTALS 2.2, 7.6–7.7): staff record the yes or the no
 * an owner gave by phone or text (owner_answered_via), with an optional note.
 * A no takes a reason, and for the first three "Block these dates" starts
 * ticked. One dialog for the trip page, Trips, Needs you and the owner face,
 * so the job reads the same everywhere. Calls the trip page's action through
 * its runner (a TripRunnerProvider above it): warnings asked about, a toast,
 * the page refreshed.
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
  const [answer, setAnswer] = useState<"YES" | "NO">("YES");
  const [reason, setReason] = useState<OwnerDeclineReason | null>(null);
  const [block, setBlock] = useState(true);
  const [via, setVia] = useState<StaffAnswerVia>("PHONE");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const no = answer === "NO" && !target.fleet;
  const canBlock = reason !== null && declineBlockKind(reason) !== null;

  function pickReason(r: OwnerDeclineReason) {
    setReason(r);
    setBlock(blocksByDefault(r));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (no && !reason) return;
    setBusy(true);
    const base = { tripBoatId: target.tripBoatId, via, note };
    const r = await run(() =>
      answerForOwnerAction(
        target.tripId,
        no
          ? { ...base, answer: "NO", reason, blockDates: canBlock && block }
          : { ...base, answer: "YES" }
      )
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
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Answer for {target.ownerLabel}</DialogTitle>
            <DialogDescription>
              {target.detail}. {no ? "The date is released for this trip." : yesWords(target.stage)}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            {target.fleet ? null : (
              <Field label="Their answer">
                <SegmentedPills
                  label={`What ${target.ownerLabel} said`}
                  options={ANSWER_OPTIONS}
                  value={answer}
                  onChange={setAnswer}
                  className="self-start"
                />
              </Field>
            )}
            <Field label="How they answered">
              <SegmentedPills
                label={`How ${target.ownerLabel} answered`}
                options={VIA_OPTIONS}
                value={via}
                onChange={setVia}
                className="self-start"
              />
            </Field>
          </div>
          {no ? (
            <div className="space-y-4">
              <Field label="Why not" required>
                {/* Nothing picked yet (null): no chip is on. */}
                <ReasonChips
                  label="Why not"
                  options={OWNER_DECLINE_REASONS}
                  labels={DECLINE_REASON_STAFF}
                  value={reason as OwnerDeclineReason}
                  onChange={pickReason}
                />
              </Field>
              {canBlock ? (
                <label className="flex items-center gap-2.5 text-sm">
                  <Checkbox checked={block} onCheckedChange={(c) => setBlock(c === true)} />
                  Block these dates on the boat&apos;s calendar
                </label>
              ) : null}
            </div>
          ) : null}
          <Field label="Note" htmlFor="answer-for-owner-note" optional>
            <Textarea
              id="answer-for-owner-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                no ? "Mike has a family trip that weekend" : "Called Mike, he's in for Saturday"
              }
              rows={3}
              maxLength={1000}
              className="resize-none"
            />
          </Field>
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
              disabled={busy || (no && !reason)}
            >
              {busy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : no ? (
                "Record the no"
              ) : (
                "Record the yes"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
