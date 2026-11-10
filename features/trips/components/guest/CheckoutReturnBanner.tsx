"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { Loader2 } from "lucide-react";

import { checkCheckoutReturnAction } from "@/features/trips/my-trips.actions";
import type { CheckoutReturn } from "@/features/trips/my-trips.types";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { formatCents } from "@/shared/money/cents";

/**
 * The trip page's ?paid= notice, after Stripe sends the guest back: the
 * receipt once the payment has landed (rule 8.6: paid today, paid in total,
 * what's left and when it's due), a bank payment still clearing, a checkout
 * still finishing (check again), or one that didn't go through.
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
    const r = result.receipt;
    return (
      <Notice role="status" tone="success" title="Payment received" className={className}>
        {r ? (
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-3">
            <Figure label="Paid today" cents={r.paidTodayCents} />
            <Figure label="Paid in total" cents={r.paidTotalCents} />
            <Figure
              label={
                r.leftCents > 0 && r.dueDate
                  ? `Left, due ${format(parseISO(r.dueDate), "MMM d")}`
                  : "Left to pay"
              }
              cents={r.leftCents}
            />
          </dl>
        ) : null}
        <p className="mt-3 text-muted-foreground">A receipt is on its way to your inbox.</p>
      </Notice>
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

function Figure({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-meta text-muted-foreground">{label}</dt>
      <dd className="text-lead font-semibold tabular-nums">{formatCents(cents)}</dd>
    </div>
  );
}
