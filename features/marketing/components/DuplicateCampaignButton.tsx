"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { duplicateCampaign } from "@/features/marketing/marketing.actions";

/**
 * What a draft says before it's copied: stop (it has said why itself), or
 * go, with a line for the copy's toast when the copy isn't what's on screen,
 * and what to do once the copy is made, before its page opens.
 */
export type BeforeCopy = () => Promise<
  { go: false } | { go: true; note?: string; afterCopy?: () => void }
>;

/**
 * "Make a copy", on every campaign's page: copies it, whatever its status,
 * into a new draft named "<name> (copy)" and opens it. On one that's been
 * sent it's the gold next step, "Copy and send again" (`again`).
 * A draft saves its latest words first (`beforeCopy`), so the copy has them;
 * when that save doesn't land, `beforeCopy` says why itself (a refused link
 * to fix, or try again in a moment) and nothing is copied. One sent or
 * scheduled meanwhile is copied as it was saved, and the toast says so.
 */
export function DuplicateCampaignButton({
  campaignId,
  again = false,
  beforeCopy,
}: {
  campaignId: string;
  again?: boolean;
  beforeCopy?: BeforeCopy;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    const ready: Awaited<ReturnType<BeforeCopy>> = beforeCopy ? await beforeCopy() : { go: true };
    if (!ready.go) {
      setBusy(false);
      return;
    }
    const result = await duplicateCampaign(campaignId).catch(() => null);
    if (result?.success && result.data) {
      ready.afterCopy?.();
      toast({ title: result.message ?? "Copied as a new draft", description: ready.note });
      router.push(`/admin/marketing/campaigns/${result.data.id}`);
      return;
    }
    setBusy(false);
    toast({
      title: "Not copied",
      description: result?.error ?? "Couldn't reach the server. Try again.",
      variant: "destructive",
    });
  }

  return (
    <Button
      variant={again ? "default" : "glass"}
      size="pill"
      disabled={busy}
      onClick={() => void run()}
    >
      <Copy />
      {busy ? "Copying…" : again ? "Copy and send again" : "Make a copy"}
    </Button>
  );
}
