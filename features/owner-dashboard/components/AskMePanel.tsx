"use client";

import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { EditRow } from "@/shared/components/EditRow";
import type { OwnerApproval } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { setMyBoatApprovalAction } from "../owner.actions";

/** What each setting means, in the owner's words. */
const MEANS: Record<OwnerApproval, string> = {
  ASK: "KOS asks you before each booking, by text and email. The guest pays after you say yes.",
  PRE_APPROVED: "Pre-approved: KOS books your boat and tells you, with a Can't do it link.",
};

/**
 * "Ask me before each booking" (PORTALS 4.2, 7.1), the Owner role's setting
 * on Rates and rules, changed with the pencil like every other row. Off
 * means pre-approved: KOS books the boat and tells them. An Instant Book
 * boat stays pre-approved, so the row is read-only.
 */
export function AskMePanel({
  boatId,
  ownerApproval,
  instantBook,
}: {
  boatId: string;
  ownerApproval: OwnerApproval;
  instantBook: boolean;
}) {
  const { toast } = useToast();

  return (
    <GlassPanel title="Booking requests">
      <div className="flex flex-col">
        <EditRow<OwnerApproval>
          label="Ask me before each booking"
          stacked
          readOnly={instantBook}
          value={
            <span className="flex flex-col gap-1">
              <span className="font-semibold">
                {instantBook ? "Off" : ownerApproval === "ASK" ? "On" : "Off"}
              </span>
              <span className="text-muted-foreground">
                {instantBook
                  ? "Instant Book is on, so guests book this boat without asking. Ask KOS to turn it off first."
                  : MEANS[ownerApproval]}
              </span>
            </span>
          }
          initial={ownerApproval}
          edit={(draft, set) => (
            <div className="flex flex-col gap-2.5">
              <SegmentedPills<OwnerApproval>
                label="Ask me before each booking"
                value={draft}
                onChange={set}
                options={[
                  { value: "ASK", label: "On" },
                  { value: "PRE_APPROVED", label: "Off" },
                ]}
                className="self-start"
              />
              <p className="text-sm text-muted-foreground">{MEANS[draft]}</p>
            </div>
          )}
          onSave={async (draft) => {
            const result = await setMyBoatApprovalAction({ boatId, ownerApproval: draft });
            if (result.success) toast({ title: result.message ?? "Saved" });
            return result;
          }}
        />
      </div>
    </GlassPanel>
  );
}
