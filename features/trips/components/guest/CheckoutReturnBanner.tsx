"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { checkCheckoutReturnAction } from "@/features/trips/my-trips.actions";
import type { CheckoutReturn } from "@/features/trips/my-trips.types";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";

/**
 * The trip page's ?paid= line, under the trip's status, after Stripe sends
 * the guest back: what was just paid once the payment has landed (the status
 * says what's left and the price card lists every payment, rule 8.6), a bank
 * payment still clearing, a checkout still finishing (check again), or one
 * that didn't go through.
 */
export function CheckoutReturnBanner({
  tripId,
  sessionId,
  initial,
  className,
}: {
  tripId: string;
  sessionId: string;
  initial: CheckoutReturn;
  /** Layout only. */
  className?: string;
}) {
  const router = useRouter();
  const [result, setResult] = useState(initial);
  const [busy, setBusy] = useState(false);

  const checkAgain = async () => {
    setBusy(true);
    const next = await checkCheckoutReturnAction(tripId, sessionId);
    setBusy(false);
    if (next.success && next.data) {
      setResult(next.data);
      if (next.data.state === "paid" || next.data.state === "clearing") router.refresh();
    }
  };

  if (result.state === "unknown") return null;

  if (result.state === "paid") {
    // One sentence: the trip's status and its price card say the rest.
    const paid = result.receipt ? ` of ${formatCents(result.receipt.paidTodayCents)}` : "";
    return (
      <p role="status" className={cn("text-body", className)}>
        <span className="font-semibold">Payment{paid} received.</span> A receipt is on its way to
        your inbox.
      </p>
    );
  }
  if (result.state === "clearing") {
    return (
      <Notice role="status" title="Your bank payment is clearing" className={className}>
        <p className="mt-1 text-muted-foreground">
          Bank payments take a few days. Your date is held while it clears, and we&apos;ll email you
          when it lands.
        </p>
      </Notice>
    );
  }
  if (result.state === "open") {
    return (
      <Notice role="status" title="Your payment is still finishing" className={className}>
        <p className="mt-1 text-muted-foreground">
          Stripe hasn&apos;t confirmed it yet. This usually takes a few seconds.
        </p>
        <Button
          type="button"
          variant="link"
          size="sm"
          className="mt-2"
          onClick={checkAgain}
          disabled={busy}
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          Check again
        </Button>
      </Notice>
    );
  }
  return (
    <Notice role="status" title="That payment didn't go through" className={className}>
      <p className="mt-1 text-muted-foreground">Nothing was charged. You can pay again below.</p>
    </Notice>
  );
}
