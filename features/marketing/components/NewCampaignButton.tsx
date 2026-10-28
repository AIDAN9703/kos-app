"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { createCampaign } from "@/features/marketing/marketing.actions";

/** The round gold + after the Campaigns title: starts a draft campaign and opens it. */
export function NewCampaignButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="icon"
      className="size-10 shrink-0 rounded-full"
      aria-label="New campaign"
      title="New campaign"
      disabled={busy}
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
    >
      {busy ? <Loader2 className="animate-spin" /> : <Plus />}
    </Button>
  );
}
