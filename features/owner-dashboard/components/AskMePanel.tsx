"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Switch } from "@/shared/components/ui/switch";
import type { OwnerApproval } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { setMyBoatApprovalAction } from "../owner.actions";

/**
 * "Ask me before each booking" (PORTALS 4.2, 7.1), the Owner role's switch
 * on Rates and rules. Off means pre-approved: KOS books the boat and tells
 * them. An Instant Book boat stays pre-approved.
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
  const router = useRouter();
  const { toast } = useToast();
  const [ask, setAsk] = useState(ownerApproval === "ASK");
  const [pending, start] = useTransition();

  function change(on: boolean) {
    setAsk(on);
    start(async () => {
      const result = await setMyBoatApprovalAction({ boatId, ownerApproval: on ? "ASK" : "PRE_APPROVED" });
      if (result.success) {
        toast({ title: result.message ?? "Saved" });
        router.refresh();
      } else {
        setAsk(!on);
        toast({ title: "Couldn't save that", description: result.error, variant: "destructive" });
      }
    });
  }

  return (
    <GlassPanel>
      <label className="flex items-center justify-between gap-4">
        <span className="text-[13px] font-semibold tracking-tight text-foreground">Ask me before each booking</span>
        <Switch checked={ask} disabled={pending || instantBook} onCheckedChange={change} />
      </label>
      <p className="text-sm text-muted-foreground">
        {instantBook
          ? "Instant Book is on, so guests book this boat without asking. Ask KOS to turn it off first."
          : ask
            ? "KOS asks you before each booking, by text and email. The guest pays after you say yes."
            : "Pre-approved: KOS books your boat and tells you, with a Can't do it link."}
      </p>
    </GlassPanel>
  );
}
