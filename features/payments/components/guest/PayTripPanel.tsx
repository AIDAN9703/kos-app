"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import { CreditCard, Loader2 } from "lucide-react";

import { VerifyEmailStep } from "@/features/auth/components/VerifyEmailStep";
import { TermsTick } from "@/features/trips/components/guest/TermsTick";
import { useStartCheckout } from "@/features/trips/components/guest/useStartCheckout";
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
 * checkout's option, whose Stripe page the server reuses. A trip whose guest
 * hasn't agreed to the terms (one staff made) asks for the tick first
 * (askTerms); the server records it and won't open checkout without it.
 */
export function PayTripPanel({
  tripId,
  options,
  dueDate,
  email,
  emailVerified,
  initialOption = null,
  finishing = false,
  askTerms = false,
}: {
  tripId: string;
  options: { option: CheckoutOption; amountCents: number }[];
  dueDate: LocalDate | null;
  email: string;
  emailVerified: boolean;
  initialOption?: CheckoutOption | null;
  finishing?: boolean;
  askTerms?: boolean;
}) {
  const [choice, setChoice] = useState<CheckoutOption>(
    options.find((o) => o.option === initialOption)?.option ?? options[0]?.option ?? "FULL"
  );
  const [agreed, setAgreed] = useState(false);
  const { start, busy, error, needsVerify, verified } = useStartCheckout(tripId, emailVerified);
  const chosen = options.find((o) => o.option === choice) ?? options[0];
  if (!chosen) return null;
  const choosing = options.length > 1;

  if (needsVerify) {
    return <VerifyEmailStep email={email} reason="pay" onVerified={verified} />;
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
      {askTerms ? <TermsTick id={`terms-${tripId}`} checked={agreed} onChange={setAgreed} /> : null}
      <Button
        type="button"
        onClick={() => start(chosen.option, chosen.amountCents, askTerms ? agreed : undefined)}
        disabled={busy || (askTerms && !agreed)}
        className="h-12 w-full rounded-full"
      >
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
      <p className="text-center text-xs leading-5 text-slate-500">
        Card, Apple Pay, Google Pay or bank debit, handled securely by Stripe.
      </p>
    </div>
  );
}
