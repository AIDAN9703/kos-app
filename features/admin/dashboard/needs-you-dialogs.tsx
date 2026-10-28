"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { CaptainPicker } from "@/features/crew/components/CaptainPicker";
import { useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import { assignCaptainAction, sendQuoteAction } from "@/features/trips/trip.actions";
import type { NeedsYouAction } from "@/features/reports/today.types";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Field } from "@/shared/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";

/**
 * The dialogs behind Needs you's gold buttons. Each calls the same action as
 * the trip page (through its runner: warnings asked about, a toast, the page
 * refreshed), then tells the row it's done so it leaves the list. Answer for
 * the owner is the shared AnswerForOwnerDialog (the owner face uses it too).
 */

type Of<K extends NeedsYouAction["do"]> = Extract<NeedsYouAction, { do: K }>;

interface DialogProps<A> {
  action: A;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}

function Footer({
  onCancel,
  busy,
  disabled,
  label,
}: {
  onCancel: () => void;
  busy: boolean;
  disabled?: boolean;
  label: string;
}) {
  return (
    <DialogFooter className="gap-2">
      <Button type="button" variant="glass" className="border-0" onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" className="rounded-full px-5 font-semibold" disabled={busy || disabled}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : label}
      </Button>
    </DialogFooter>
  );
}

/**
 * Assign a captain: the trip page's picker, free captains first and busy
 * ones greyed with the clash (rule 12.2). The captain is sent the trip sheet.
 */
export function AssignCaptainDialog({
  action,
  open,
  onOpenChange,
  onDone,
}: DialogProps<Of<"assign-captain">>) {
  const run = useTripRunner();

  async function assign(captainUserId: string): Promise<boolean> {
    const r = await run((ack) =>
      assignCaptainAction(action.tripId, {
        tripBoatId: action.tripBoatId,
        captainUserId,
        acknowledgeWarnings: ack,
      })
    );
    if (r.ok) {
      onOpenChange(false);
      onDone();
    }
    return r.ok;
  }

  return (
    <CaptainPicker
      open={open}
      onOpenChange={onOpenChange}
      tripBoatId={action.tripBoatId}
      boatName={action.boatName}
      onPick={assign}
    />
  );
}

/** Nudge: send the guest their trip link again, which holds the dates again (the trip page's Send again). */
export function NudgeDialog({ action, open, onOpenChange, onDone }: DialogProps<Of<"nudge">>) {
  const run = useTripRunner();
  const [email, setEmail] = useState(Boolean(action.email));
  const [sms, setSms] = useState(false);
  const [busy, setBusy] = useState(false);
  const hold =
    action.holdHours < 48 ? `${action.holdHours} hours` : `${action.holdHours / 24} days`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run((ack) =>
      sendQuoteAction({
        tripId: action.tripId,
        email,
        sms: sms && action.canText,
        holdHours: action.holdHours,
        acknowledgeWarnings: ack,
      })
    );
    setBusy(false);
    if (r.ok) {
      onOpenChange(false);
      onDone();
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid grid-cols-1 gap-5">
          <DialogHeader>
            <DialogTitle>Send {action.guestFirstName} the trip link again</DialogTitle>
            <DialogDescription>It holds the dates for {hold} from now.</DialogDescription>
          </DialogHeader>
          <Field label="Send it by">
            <div className="flex flex-col gap-3 text-sm text-foreground">
              <label className="flex items-center gap-2.5">
                <Checkbox
                  checked={email}
                  onCheckedChange={(c) => setEmail(c === true)}
                  disabled={!action.email}
                />
                <span>Email{action.email ? ` ${action.email}` : " (no email on file)"}</span>
              </label>
              <label className="flex items-start gap-2.5">
                <Checkbox
                  checked={sms && action.canText}
                  onCheckedChange={(c) => setSms(c === true)}
                  disabled={!action.canText}
                  className="mt-0.5"
                />
                <span>
                  Text{action.phone ? ` ${action.phone}` : ""}
                  {!action.canText ? (
                    <span className="block text-xs text-muted-foreground">
                      {action.phone ? "They haven't agreed to texts." : "No phone on file."}
                    </span>
                  ) : null}
                </span>
              </label>
            </div>
          </Field>
          <Footer
            onCancel={() => onOpenChange(false)}
            busy={busy}
            disabled={!email && !(sms && action.canText)}
            label="Send"
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
