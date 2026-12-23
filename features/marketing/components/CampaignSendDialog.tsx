"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/shared/components/ui/button";
import { DateTimePicker } from "@/shared/components/ui/date-time-picker";
import { Textarea } from "@/shared/components/ui/textarea";
import { Field } from "@/shared/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { SegmentedPills } from "@/shared/admin/filters";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { scheduleProblem } from "@/features/marketing/domain/campaign-rules";
import { updateMailingAddress } from "@/features/marketing/marketing.actions";
import { SyncContactsButton } from "./SyncContactsButton";
import type { CampaignFieldId, SendBlocker } from "./send-blockers";
import { newContactsLine, people } from "./screen-words";

/** The editor's input with this id, brought into view with the cursor in it. */
export function focusField(id: CampaignFieldId) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.focus({ preventScroll: true });
}

/** The missing mailing address, typed in right there by someone who may change settings. */
function AddressFix({ onSaved }: { onSaved: (address: string) => void }) {
  const router = useRouter();
  const { toast } = useToast();
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    const value = address.trim();
    setSaving(true);
    const result = await updateMailingAddress(value).catch(() => null);
    setSaving(false);
    if (result?.success) {
      toast({ title: result.message ?? "Address saved" });
      onSaved(value);
      router.refresh();
    } else {
      toast({
        title: "Address not saved",
        description: result?.error ?? "Couldn't reach the server. Try again.",
        variant: "destructive",
      });
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Field
        label="Mailing address"
        htmlFor="send-mailing-address"
        hint="Printed in the footer of every campaign."
      >
        <Textarea
          id="send-mailing-address"
          rows={3}
          value={address}
          maxLength={600}
          disabled={saving}
          aria-describedby="send-mailing-address-message"
          placeholder="Street, City, State ZIP"
          onChange={(e) => setAddress(e.target.value)}
        />
      </Field>
      <Button
        variant="glass"
        size="pill-sm"
        className="self-start"
        disabled={saving || !address.trim()}
        onClick={() => void save()}
      >
        {saving ? "Saving…" : "Save address"}
      </Button>
    </div>
  );
}

/**
 * The Send dialog: who it goes to, now or at a time, or what still stops
 * it. Every blocker is fixed where it shows: a field to write jumps there
 * (the dialog closes and the cursor lands in it), waiting unsubscribes get
 * Sync now, and a missing mailing address is typed in by whoever may change
 * settings (anyone else is told a super admin adds it). `onSend` saves the
 * draft first and says whether it went.
 */
export function CampaignSendDialog({
  open,
  onOpenChange,
  title,
  audienceLabel,
  recipients,
  blockers,
  pending,
  pendingUnsubscribes,
  onAddressSaved,
  onSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The subject, or the campaign's name. */
  title: string;
  audienceLabel: string;
  recipients: number;
  blockers: SendBlocker[];
  /** Every contact change still to sync, and the unsubscribes among them. */
  pending: number;
  pendingUnsubscribes: number;
  onAddressSaved: (address: string) => void;
  onSend: (scheduledAt: string | null) => Promise<boolean>;
}) {
  const [when, setWhen] = useState<"now" | "later">("now");
  const [scheduleAt, setScheduleAt] = useState("");
  const [sending, setSending] = useState(false);
  const jumpTo = useRef<CampaignFieldId | null>(null);

  const timeProblem =
    when === "later" && scheduleAt ? scheduleProblem(new Date(scheduleAt), new Date()) : null;
  const newContacts = pending - pendingUnsubscribes;

  function jump(field: CampaignFieldId) {
    jumpTo.current = field;
    onOpenChange(false);
  }

  async function send() {
    setSending(true);
    // The picker's value is already an instant (ISO).
    const sent = await onSend(when === "later" && scheduleAt ? scheduleAt : null);
    setSending(false);
    if (sent) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !sending && onOpenChange(o)}>
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(e) => {
          const field = jumpTo.current;
          if (!field) return;
          jumpTo.current = null;
          e.preventDefault();
          focusField(field);
        }}
      >
        <DialogHeader>
          <DialogTitle>Send “{title}”</DialogTitle>
          <DialogDescription>
            To {audienceLabel} · {people(recipients)}. People who unsubscribed are skipped.
          </DialogDescription>
        </DialogHeader>

        {blockers.length > 0 ? (
          <ul className="flex flex-col divide-y divide-warning/25 rounded-xl bg-warning-soft px-4 text-sm text-warning ring-1 ring-inset ring-warning/40">
            {blockers.map((b) => (
              <li
                key={b.message}
                className={
                  b.kind === "address" && b.canFix
                    ? "flex flex-col gap-3 py-3"
                    : "flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                }
              >
                <span className="min-w-0">{b.message}</span>
                {b.kind === "address" ? (
                  b.canFix ? (
                    <AddressFix onSaved={onAddressSaved} />
                  ) : null
                ) : b.kind === "sync" ? (
                  <span className="self-start sm:self-auto">
                    <SyncContactsButton pending={pending} size="pill-sm" label="Sync now" />
                  </span>
                ) : b.field ? (
                  <Button
                    variant="glass"
                    size="pill-sm"
                    className="self-start sm:self-auto"
                    onClick={() => b.field && jump(b.field)}
                  >
                    {b.fix}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col gap-4">
            {newContacts > 0 && (
              <div className="flex flex-col gap-2 text-sm text-muted-foreground">
                <p>{newContactsLine(newContacts)}</p>
                <span className="self-start">
                  <SyncContactsButton pending={pending} size="pill-sm" label="Sync now" />
                </span>
              </div>
            )}
            <SegmentedPills
              label="When"
              value={when}
              onChange={setWhen}
              className="self-start"
              options={[
                { value: "now", label: "Send now" },
                { value: "later", label: "Schedule" },
              ]}
            />
            {when === "later" && (
              <Field label="Send at" htmlFor="send-at" error={timeProblem}>
                {/* No timeZone: the team's clock (Eastern), named in the field. */}
                <DateTimePicker id="send-at" value={scheduleAt} onChange={setScheduleAt} />
              </Field>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            variant="glass"
            size="pill"
            onClick={() => onOpenChange(false)}
            disabled={sending}
          >
            Cancel
          </Button>
          <Button
            size="pill"
            disabled={
              sending ||
              blockers.length > 0 ||
              (when === "later" && (!scheduleAt || timeProblem !== null))
            }
            onClick={() => void send()}
          >
            {sending
              ? when === "later"
                ? "Scheduling…"
                : "Sending…"
              : when === "later"
                ? "Schedule"
                : `Send to ${people(recipients)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
