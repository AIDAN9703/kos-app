"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { syncContacts } from "@/features/marketing/marketing.actions";
import { SYNC_SKIP_MAX } from "@/features/marketing/marketing.validation";
import { contacts, refusedWords } from "./screen-words";

/**
 * "Sync contacts", beside whatever says the list is behind: brings the email service (Resend)
 * up to date now, instead of at the hourly sync. People still waiting to go
 * on its list would miss the campaign, and ones who still have to come off it
 * hold the send. Each call does a slice; this keeps calling until nothing
 * remains, or only contacts the service refused (each slice skips the ones
 * refused before it). Inside an amber Notice it's the `warning` button.
 */
export function SyncContactsButton({
  pending,
  variant = "glass",
}: {
  pending: number;
  variant?: "glass" | "warning";
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [remaining, setRemaining] = useState<number | null>(null);

  async function run() {
    setRemaining(pending);
    let pushed = 0;
    let refused: string | null = null;
    const skipIds: string[] = [];
    for (;;) {
      const result = await syncContacts(skipIds).catch(() => null);
      if (!result?.success || !result.data) {
        toast({
          title: "Sync stopped",
          description: result?.error ?? "Couldn't reach the server. Try again.",
          variant: "destructive",
        });
        break;
      }
      const d = result.data;
      pushed += d.pushed;
      skipIds.push(...d.failedIds);
      refused ??= d.refused;
      setRemaining(d.remaining);
      if (d.error) {
        toast({ title: "Sync stopped", description: d.error, variant: "destructive" });
        break;
      }
      if (d.remaining === 0) {
        toast({
          title: pushed > 0 ? `${contacts(pushed)} synced` : "Contacts are up to date",
        });
        break;
      }
      const movedOn = d.pushed > 0 || d.failedIds.length > 0;
      if (d.read === 0 || !movedOn || skipIds.length >= SYNC_SKIP_MAX) {
        toast({
          title: `${contacts(d.remaining)} not synced`,
          description: `${refusedWords(d.remaining, refused)} The next hourly sync will try again.`,
          variant: "destructive",
        });
        break;
      }
    }
    setRemaining(null);
    router.refresh();
  }

  return (
    <Button
      variant={variant}
      size="pill-sm"
      disabled={remaining !== null}
      onClick={() => void run()}
    >
      <RefreshCw className={remaining !== null ? "animate-spin" : undefined} />
      {remaining !== null ? `Syncing… ${remaining.toLocaleString()} left` : "Sync contacts"}
    </Button>
  );
}
