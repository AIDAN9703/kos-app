"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SettingsNewButton } from "@/features/settings/components/SettingsTabs";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { createCampaign } from "@/features/marketing/marketing.actions";

/** The Campaigns tab's gold "New campaign" (on the tabs' row): starts a draft campaign and opens it. */
export function NewCampaignButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <SettingsNewButton
      label="New campaign"
      busy={busy}
      onClick={async () => {
        setBusy(true);
        const result = await createCampaign();
        if (result.success && result.data)
          router.push(`/admin/settings/campaigns/${result.data.id}`);
        else {
          setBusy(false);
          toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        }
      }}
    />
  );
}
