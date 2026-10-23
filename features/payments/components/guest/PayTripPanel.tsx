"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import { CreditCard, Loader2 } from "lucide-react";

import { VerifyEmailStep } from "@/features/auth/components/VerifyEmailStep";
import { startMyCheckoutAction } from "@/features/payments/checkout.actions";
import type { LocalDate } from "@/shared/domain/local-time";
import type { CheckoutOption } from "@/shared/domain/values";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";

const OPTION_WORDS: Record<CheckoutOption, string> = {
  DEPOSIT: "Pay the deposit",
  FULL: "Pay in full",
  BALANCE: "Pay the balance",
};

/**
 * Pay for the guest's own trip at Stripe: the deposit or the full price before
 * the due date, then the balance (rule 8.1). The amounts are the server's
 * (tripMoney's options), service fee included. A guest whose email isn't
 * verified proves it first, by an emailed code (rule 2.2). Back from an
 * Instant Book checkout they left (`finishing`), it picks the open
 * checkout's option, whose Stripe page the server reuses.
 */
export function PayTripPanel({
  tripId,
  options,
  dueDate,
  email,
  emailVerified,
  initialOption = null,
  finishing = false,
}: {
  tripId: string;
  options: { option: CheckoutOption; amountCents: number }[];
  dueDate: LocalDate | null;
  email: string;
  emailVerified: boolean;
  initialOption?: CheckoutOption | null;
  finishing?: boolean;
}) {
  const [choice, setChoice] = useState<CheckoutOption>(
    options.find((o) => o.option === initialOption)?.option ?? options[0]?.option ?? "FULL"
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsVerify, setNeedsVerify] = useState(!emailVerified);
  const chosen = options.find((o) => o.option === choice) ?? options[0];
  if (!chosen) return null;
  const choosing = options.length > 1;

  const pay = async () => {
    setBusy(true);
    setError(null);
    const result = await startMyCheckoutAction(tripId, chosen.option);
    if (result.success && result.data) {
      window.location.href = result.data.url;
      return;
    }
    setBusy(false);
    if (result.needsEmailVerification) setNeedsVerify(true);
    setError(result.error ?? "We couldn't open checkout.");
  };

  if (needsVerify) {
    return <VerifyEmailStep email={email} reason="pay" onVerified={() => setNeedsVerify(false)} />;
  }

  return (
    <div className="space-y-3">
      {choosing ? (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How much to pay now">
          {options.map((o) => (
            <button
              key={o.option}
              type="button"
              role="radio"
              aria-checked={o.option === chosen.option}
              onClick={() => setChoice(o.option)}
              className={cn(
                "rounded-xl px-3 py-2.5 text-left transition-colors",
                o.option === chosen.option
                  ? "bg-primary/10 ring-2 ring-primary"
                  : "bg-white ring-1 ring-slate-200 hover:bg-slate-100"
              )}
            >
              <span className="block text-sm font-semibold text-primary">
                {OPTION_WORDS[o.option]}
              </span>
              <span className="block text-xs text-slate-500">{formatCents(o.amountCents)} now</span>
            </button>
          ))}
        </div>
      ) : null}
      <Button type="button" onClick={pay} disabled={busy} className="h-12 w-full rounded-full">
        {busy ? <Loader2 className="animate-spin" /> : <CreditCard />}
        {busy
          ? "Opening checkout…"
          : `${finishing ? "Finish paying" : OPTION_WORDS[chosen.option]} · ${formatCents(chosen.amountCents)}`}
      </Button>
      {chosen.option === "DEPOSIT" && dueDate ? (
        <p className="text-center text-xs leading-5 text-slate-500">
          The rest is due by {format(parseISO(dueDate), "MMM d")}.
        </p>
      ) : null}
      {error ? <p className="text-center text-sm text-destructive">{error}</p> : null}
      <p className="text-center text-[11px] leading-5 text-slate-500">
        Card, Apple Pay, Google Pay or bank debit, handled securely by Stripe.
      </p>
    </div>
  );
}
