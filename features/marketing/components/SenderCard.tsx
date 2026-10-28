"use client";

import { GlassPanel } from "@/shared/admin/components/glass";
import { EditableField } from "@/shared/components/EditableField";
import { updateMailingAddress } from "@/features/marketing/marketing.actions";

/**
 * Who campaigns come from, and the postal address their footer must carry.
 * The one place the address is edited (Business rules shows it read-only).
 */
export function SenderCard({
  from,
  mailingAddress,
}: {
  from: string;
  mailingAddress: string | null;
}) {
  return (
    <GlassPanel title="Sender" className="gap-0 pb-1">
      {/* Read-only, laid out like the EditableField row under it. */}
      <div className="min-w-0 border-b border-border py-4">
        <p className="text-[13px] font-medium text-muted-foreground">Sent from</p>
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
        displayValue={mailingAddress ?? "Not set. Campaigns can't be sent until it is."}
        editDescription="Printed in the footer of every campaign. US law requires a real postal address."
        onSave={(v) => updateMailingAddress(v.address ?? "")}
      />
    </GlassPanel>
  );
}
