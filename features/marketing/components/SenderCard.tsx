"use client";

import { GlassPanel } from "@/shared/admin/components/glass";
import { Badge } from "@/shared/components/ui/badge";
import { EditableField } from "@/shared/components/EditableField";
import { updateMailingAddress } from "@/features/marketing/marketing.actions";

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
      title="Sender"
      aside={canEdit ? null : <span className="text-[13px] text-muted-foreground">Read-only</span>}
      rows
    >
      {/* Read-only, laid out like the EditableField row under it. */}
      <div className="min-w-0 border-b border-border py-4">
        <p className="text-[13px] text-muted-foreground">Sent from</p>
        <p className="mt-0.5 break-words text-[15px] text-foreground">{from}</p>
      </div>
      <EditableField
        label="Mailing address"
        fields={[
          {
            key: "address",
            label: "Mailing address",
            type: "textarea",
            placeholder: "Street, City, State ZIP",
          },
        ]}
        values={{ address: mailingAddress }}
        // The row shows the address on its lines.
        displayValue={mailingAddress ?? "Not set"}
        aside={mailingAddress ? null : <Badge tone="warning">Needed to send</Badge>}
        description="Printed in the footer of every campaign. US law requires a real postal address."
        readOnly={!canEdit}
        onSave={(v) => updateMailingAddress(v.address ?? "")}
      />
    </GlassPanel>
  );
}
