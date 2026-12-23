"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UserCheck } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { checkUnsubscribesWithResend } from "@/features/marketing/marketing.actions";
import { checkingLabel, checkResultLine, checkStoppedLine } from "./screen-words";

/** Where a stopped check got to, so Retry carries on from there with the totals so far. */
interface Stopped {
  checked: number;
  newly: number;
  error: string;
  next: string | null;
}

/**
 * Mailing list's "Check unsubscribes", beside Sync: one pass over the
 * contacts the email service (Resend) holds, recording as unsubscribed
 * everyone it has as unsubscribed whom KOS still has subscribed (a missed
 * webhook). Each call reads about 20 seconds' worth; this keeps calling
 * with the place the last one stopped until every contact is read. While it
 * runs the button says "Checking…", then how many so far once the first call
 * is back; when it's done a muted line says what it found ("Checked 4,790, 3
 * newly unsubscribed"). If it stops (a rate limit, an outage) the line says
 * why in plain words, and Retry carries on from where it stopped.
 */
export function CheckUnsubscribesButton() {
  const router = useRouter();
  const [checking, setChecking] = useState<number | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [stopped, setStopped] = useState<Stopped | null>(null);

  async function run(from: Stopped | null) {
    let after = from?.next ?? null;
    let checked = from?.checked ?? 0;
    let newly = from?.newly ?? 0;
    setDone(null);
    setStopped(null);
    setChecking(checked);
    for (;;) {
      const result = await checkUnsubscribesWithResend(after).catch(() => null);
      if (!result?.success || !result.data) {
        setStopped({
          checked,
          newly,
          error: result?.error ?? "Couldn't reach the server",
          next: after,
        });
        break;
      }
      const d = result.data;
      checked += d.checked;
      newly += d.newlyUnsubscribed;
      setChecking(checked);
      if (d.error) {
        setStopped({ checked, newly, error: d.error, next: d.next });
        break;
      }
      if (d.next === null) {
        setDone(checkResultLine(checked, newly));
        break;
      }
      after = d.next;
    }
    setChecking(null);
    router.refresh();
  }

  const busy = checking !== null;
  return (
    <>
      {/* The line sits before the toolbar's buttons, so they keep their places. */}
      {done && !busy ? (
        <span role="status" className="order-first text-[13px] text-muted-foreground">
          {done}
        </span>
      ) : null}
      {stopped && !busy ? (
        <span role="status" className="order-first">
          <RetryPill onRetry={() => void run(stopped)}>
            {checkStoppedLine(stopped.checked, stopped.newly, stopped.error)}
          </RetryPill>
        </span>
      ) : null}
      <Button variant="glass" size="pill" disabled={busy} onClick={() => void run(null)}>
        <UserCheck className={busy ? "animate-pulse" : undefined} />
        {checking !== null ? checkingLabel(checking) : "Check unsubscribes"}
      </Button>
    </>
  );
}
