"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { checkUnsubscribesWithResend } from "@/features/marketing/marketing.actions";
import { checkResultLine } from "./screen-words";

/** Where a stopped check got to, so Retry carries on from there with the totals so far. */
interface Stopped {
  checked: number;
  newly: number;
  error: string;
  next: string | null;
}

/**
 * Check unsubscribes: one pass over the contacts the email service (Resend)
 * holds, recording as unsubscribed everyone it has as unsubscribed whom KOS
 * still has subscribed (a missed webhook). Each call reads about 20 seconds'
 * worth; this keeps calling with the place the last one stopped until every
 * contact is read. `checking` is how many so far while it runs, `done` what
 * it found; when it stops (a rate limit, an outage) `stopped` says where and
 * why, and `run(stopped)` carries on.
 */
export function useUnsubscribeCheck() {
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

  return { checking, done, stopped, run };
}
