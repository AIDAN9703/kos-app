"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { createCampaign } from "@/features/marketing/marketing.actions";

/** Campaigns' gold "New campaign" (in the section's title row): starts a draft campaign and opens it. */
export function NewCampaignButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <SectionNewButton
      label="New campaign"
      busy={busy}
      onClick={async () => {
        setBusy(true);
        const result = await createCampaign();
        if (result.success && result.data)
          router.push(`/admin/marketing/campaigns/${result.data.id}`);
        else {
          setBusy(false);
          toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        }
      }}
    />
  );
}
