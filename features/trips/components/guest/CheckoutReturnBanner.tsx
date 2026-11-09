"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";

import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { checkCheckoutReturnAction } from "@/features/trips/my-trips.actions";
import type { CheckoutReturn } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";

/**
 * The trip page's ?paid= card, after Stripe sends the guest back: the
 * receipt once the payment has landed (rule 8.6: paid today, paid in total,
 * what's left and when it's due), a bank payment still clearing, a checkout
 * still finishing (check again), or one that didn't go through.
 */
export function CheckoutReturnBanner({
  tripId,
  sessionId,
  initial,
}: {
  tripId: string;
  sessionId: string;
  initial: CheckoutReturn;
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
      <Banner tone="success" icon={<CheckCircle2 className="size-5" />} title="Payment received">
        {r ? (
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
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
        <p className="mt-3 text-[15px] leading-6 text-slate-600">
          A receipt is on its way to your inbox.
        </p>
      </Banner>
    );
  }
  if (result.state === "clearing") {
    return (
      <Banner
        tone="accent"
        icon={<Clock className="size-5" />}
        title="Your bank payment is clearing"
      >
        <p className="mt-1 text-[15px] leading-6 text-slate-600">
          Bank payments take a few days. Your date is held while it clears, and we&apos;ll email you
          when it lands.
        </p>
      </Banner>
    );
  }
  if (result.state === "open") {
    return (
      <Banner
        tone="accent"
        icon={<Clock className="size-5" />}
        title="Your payment is still finishing"
      >
        <p className="mt-1 text-[15px] leading-6 text-slate-600">
          Stripe hasn&apos;t confirmed it yet. This usually takes a few seconds.
        </p>
        <Button
          type="button"
          variant="soft"
          size="sm"
          className="mt-3"
          onClick={checkAgain}
          disabled={busy}
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          Check again
        </Button>
      </Banner>
    );
  }
  return (
    <Banner
      tone="destructive"
      icon={<XCircle className="size-5" />}
      title="That payment didn't go through"
    >
      <p className="mt-1 text-[15px] leading-6 text-slate-600">
        Nothing was charged. You can pay again below.
      </p>
    </Banner>
  );
}

function Banner({
  tone,
  icon,
  title,
  children,
}: {
  tone: "success" | "accent" | "destructive";
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status">
      <ProfileCard>
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              tone === "success" && "text-success",
              tone === "accent" && "text-primary",
              tone === "destructive" && "text-destructive"
            )}
          >
            {icon}
          </span>
          <p className="text-base font-semibold text-primary">{title}</p>
        </div>
        {children}
      </ProfileCard>
    </div>
  );
}

function Figure({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums text-primary">{formatCents(cents)}</dd>
    </div>
  );
}
