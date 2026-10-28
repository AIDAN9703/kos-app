"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { syncContacts } from "@/features/marketing/marketing.actions";
import { SYNC_SKIP_MAX } from "@/features/marketing/marketing.validation";

/**
 * Pushes waiting consent changes to Resend now, instead of at the hourly
 * sync. Each call does a slice; this keeps calling until nothing remains, or
 * only contacts Resend refused (each slice skips the ones refused before it).
 * Nobody is added to the list by syncing.
 */
export function SyncContactsButton({ pending }: { pending: number }) {
  const router = useRouter();
  const { toast } = useToast();
  const [remaining, setRemaining] = useState<number | null>(null);

  async function run() {
    setRemaining(pending);
    let pushed = 0;
    let refused: string | null = null;
    const skipIds: string[] = [];
    for (;;) {
      const result = await syncContacts(skipIds);
      if (!result.success || !result.data) {
        toast({ title: "Sync stopped", description: result.error, variant: "destructive" });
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
          title:
            pushed > 0
              ? `${pushed.toLocaleString()} contacts synced to Resend`
              : "Everything's in sync",
        });
        break;
      }
      const movedOn = d.pushed > 0 || d.failedIds.length > 0;
      if (d.read === 0 || !movedOn || skipIds.length >= SYNC_SKIP_MAX) {
        toast({
          title: `${d.remaining.toLocaleString()} contacts couldn't be synced`,
          description: `${refused ? `Resend refused them (${refused}). ` : "Resend refused them. "}The hourly sync tries again.`,
          variant: "destructive",
        });
        break;
      }
    }
    setRemaining(null);
    router.refresh();
  }

  return (
    <Button variant="glass" size="pill" disabled={remaining !== null} onClick={() => void run()}>
      <RefreshCw className={remaining !== null ? "animate-spin" : undefined} />
      {remaining !== null ? `Syncing… ${remaining.toLocaleString()} left` : "Sync to Resend"}
    </Button>
  );
}
