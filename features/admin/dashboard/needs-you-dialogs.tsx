"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import type { CrewOption } from "@/features/trips/trip-page.types";
import { useTripRunner } from "@/features/trips/components/trip-page/TripRunner";
import { assignCaptainAction, sendQuoteAction } from "@/features/trips/trip.actions";
import type { NeedsYouAction } from "@/features/reports/today.types";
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

/** Assign a captain: the active captains, as on the trip page (rule 12.2). */
export function AssignCaptainDialog({
  action,
  captains,
  open,
  onOpenChange,
  onDone,
}: DialogProps<Of<"assign-captain">> & { captains: CrewOption[] }) {
  const run = useTripRunner();
  const [busy, setBusy] = useState(false);

  async function assign(captainUserId: string) {
    setBusy(true);
    const r = await run((ack) =>
      assignCaptainAction(action.tripId, {
        tripBoatId: action.tripBoatId,
        captainUserId,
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
      <DialogContent className="rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Captain for {action.boatName}</DialogTitle>
          <DialogDescription>Active captains with a license on file.</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-1">
          {captains.map((c) => (
            <button
              key={c.userId}
              type="button"
              disabled={busy}
              onClick={() => void assign(c.userId)}
              className="flex w-full min-w-0 flex-col rounded-xl bg-glass-inset px-3 py-2 text-left transition-colors hover:bg-foreground/10 disabled:opacity-60"
            >
              <span className="truncate text-sm font-medium">{c.name}</span>
              <span className="truncate text-xs text-muted-foreground">{c.email}</span>
            </button>
          ))}
          {captains.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No active captains yet. Promote someone from their person page.
            </p>
          ) : null}
        </div>
        {busy ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Saving
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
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
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Send {action.guestFirstName} the trip link again</DialogTitle>
            <DialogDescription>It holds the dates for {hold} from now.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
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
