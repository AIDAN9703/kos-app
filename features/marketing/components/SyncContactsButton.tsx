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
 * Pushes waiting consent changes to the email service (Resend) now, instead
 * of at the hourly sync. Each call does a slice; this keeps calling until
 * nothing remains, or only contacts the service refused (each slice skips
 * the ones refused before it). Nobody is added to the list by syncing.
 * Mailing list's toolbar shows it at the pill size; the Send dialog, where a
 * waiting unsubscribe holds a campaign, at `pill-sm` as "Sync now".
 */
export function SyncContactsButton({
  pending,
  size = "pill",
  label = "Sync",
}: {
  pending: number;
  size?: "pill" | "pill-sm";
  label?: string;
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
          title: pushed > 0 ? `${contacts(pushed)} synced` : "Everything's in sync",
        });
        break;
      }
      const movedOn = d.pushed > 0 || d.failedIds.length > 0;
      if (d.read === 0 || !movedOn || skipIds.length >= SYNC_SKIP_MAX) {
        toast({
          title: `${contacts(d.remaining)} couldn't be synced`,
          description: `${refusedWords(d.remaining, refused)} The hourly sync tries again.`,
          variant: "destructive",
        });
        break;
      }
    }
    setRemaining(null);
    router.refresh();
  }

  return (
    <Button variant="glass" size={size} disabled={remaining !== null} onClick={() => void run()}>
      <RefreshCw className={remaining !== null ? "animate-spin" : undefined} />
      {remaining !== null ? `Syncing… ${remaining.toLocaleString()} left` : label}
    </Button>
  );
}
