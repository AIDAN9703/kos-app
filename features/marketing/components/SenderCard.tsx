"use client";

import { updateMailingAddress } from "@/features/marketing/marketing.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EditRow, InfoRow } from "@/shared/components/EditRow";
import { Badge } from "@/shared/components/ui/badge";
import { Textarea } from "@/shared/components/ui/textarea";

const HINT_ID = "sender-mailing-address-hint";

/**
 * Who campaigns come from, and the postal address their footer must carry:
 * the one place it's shown and edited (Business rules links here; a super
 * admin edits it, `canEdit`). Missing, it says so in amber, since no
 * campaign can go out without it.
 */
export function SenderCard({
  from,
  mailingAddress,
  canEdit,
}: {
  from: string;
  mailingAddress: string | null;
  canEdit: boolean;
}) {
  return (
    <GlassPanel
      title="Sender details"
      aside={canEdit ? null : <span className="text-[13px] text-muted-foreground">Read-only</span>}
      rows
      className="h-full"
    >
      <InfoRow label="From" value={<span className="break-words">{from}</span>} slot={canEdit} />
      <EditRow
        label="Mailing address"
        value={
          mailingAddress ? (
            // On its own lines, as it's printed.
            <span className="block whitespace-pre-line">{mailingAddress}</span>
          ) : (
            <Badge tone="warning">Required to send</Badge>
          )
        }
        initial={mailingAddress ?? ""}
        edit={(address, set) => (
          // The open row shows its label over this, so the field only names it for screen readers.
          <div className="flex flex-col gap-1.5">
            <Textarea
              rows={3}
              value={address}
              aria-label="Mailing address"
              aria-describedby={HINT_ID}
              placeholder="Street, City, State ZIP"
              onChange={(e) => set(e.target.value)}
            />
            <p id={HINT_ID} className="text-xs leading-relaxed text-muted-foreground">
              Shown in the footer of every marketing email, as US law requires.
            </p>
          </div>
        )}
        onSave={(address) => updateMailingAddress(address.trim())}
        readOnly={!canEdit}
      />
    </GlassPanel>
  );
}
