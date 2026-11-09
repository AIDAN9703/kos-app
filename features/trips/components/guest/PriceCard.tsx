import { formatInTimeZone } from "date-fns-tz";
import type { ReactNode } from "react";

import { PayTripPanel } from "@/features/payments/components/guest/PayTripPanel";
import { BillingPortalButton } from "@/features/profile/components/BillingPortalButton";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { dueDateLabel } from "@/features/profile/trip-presentation";
import { lengthWords } from "@/features/trips/domain/money-card-facts";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { PAYMENT_METHOD_LABELS } from "@/features/trips/trip-presentation";
import { STRIPE_PAYMENT_METHODS, type PaymentMethod } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";

const STRIPE_METHODS: readonly PaymentMethod[] = STRIPE_PAYMENT_METHODS;

/**
 * The price as a receipt (#pay): every line, the service fee among them
 * (rule 4.1), the total; each payment and refund, adding up to what's paid;
 * the balance and when it's due (or that it's paid in full); then Pay.
 */
export function PriceCard({
  trip,
  viewer,
  className,
}: {
  trip: MyTripVM;
  viewer: { email: string; emailVerified: boolean };
  className?: string;
}) {
  const { money, timezone } = trip;
  const closed = trip.stage === "CANCELLED" || trip.stage === "LOST";
  const due = money.dueDate ? dueDateLabel(money.dueDate) : null;
  const paid = trip.payments.length > 0 || trip.refunds.length > 0;
  // The card portal knows only Stripe payments (a bank debit still clearing is one).
  const paidAtStripe = trip.payments.some(
    (p) => p.state === "PROCESSING" || (p.method !== null && STRIPE_METHODS.includes(p.method))
  );

  return (
    <ProfileCard id="pay" title="Price details" className={className}>
      {trip.lines.length > 0 ? (
        <dl className="space-y-2.5">
          {trip.lines.map((line, i) => (
            <Line key={`${line.label}-${i}`} {...lineWords(line, trip)} cents={line.amountCents} />
          ))}
          <div className="flex items-baseline justify-between gap-4 border-t border-slate-200/80 pt-3">
            <dt className="text-[15px] font-semibold text-primary">Total</dt>
            <dd className="text-[15px] font-semibold tabular-nums text-primary">
              {formatCents(money.totalCents)}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-[15px] leading-6 text-slate-600">
          We&apos;re pricing your trip. The total, with everything included, appears here and in
          your email.
        </p>
      )}

      {paid ? (
        <div className="mt-4 border-t border-slate-200/80 pt-4">
          <h3 className="text-sm font-semibold text-primary">Payments</h3>
          <dl className="mt-2.5 space-y-2.5">
            {trip.payments.map((p, i) => (
              <Line
                key={i}
                label={`${p.receivedAt ? `Paid ${formatInTimeZone(p.receivedAt, timezone, "MMM d")}` : "Clearing"}${p.method ? ` · ${PAYMENT_METHOD_LABELS[p.method]}` : ""}`}
                cents={p.amountCents}
              />
            ))}
            {trip.refunds.map((r, i) => (
              <Line
                key={`refund-${i}`}
                label={`${r.dispute ? "Card dispute" : r.status === "PENDING" ? "Refund on its way" : "Refund"}${r.refundedAt ? ` · ${formatInTimeZone(r.refundedAt, timezone, "MMM d")}` : ""}`}
                cents={-r.amountCents}
              />
            ))}
          </dl>
        </div>
      ) : null}

      {trip.lines.length > 0 && !closed ? (
        <div className="mt-4 flex items-start justify-between gap-4 border-t border-slate-200/80 pt-4">
          <div>
            <p className="text-[15px] font-semibold text-primary">Balance</p>
            {money.balanceCents > 0 && due ? (
              <p
                className={cn(
                  "text-[13px]",
                  trip.overdue ? "font-semibold text-destructive" : "text-slate-500"
                )}
              >
                {trip.overdue ? `Overdue since ${due}` : `Due ${due}`}
              </p>
            ) : null}
          </div>
          {money.balanceCents > 0 ? (
            <p className="text-[15px] font-semibold tabular-nums text-primary">
              {formatCents(money.balanceCents)}
            </p>
          ) : (
            <p className="text-[15px] font-semibold text-success">Paid in full</p>
          )}
        </div>
      ) : null}

      {trip.canPay ? (
        <div className="mt-5">
          <PayTripPanel
            tripId={trip.tripId}
            options={money.options}
            dueDate={money.dueDate}
            email={viewer.email}
            emailVerified={viewer.emailVerified}
            initialOption={trip.openCheckoutOption}
            finishing={trip.inCheckout}
          />
        </div>
      ) : null}

      {paid || trip.canPay ? (
        <p className="mt-4 text-[13px] text-slate-500">Every receipt is emailed to you.</p>
      ) : null}
      {paidAtStripe ? (
        <div className="mt-3">
          <BillingPortalButton />
        </div>
      ) : null}
    </ProfileCard>
  );
}

/** A charter line says "Charter", with its boat and length under it; the rest keep their label. */
function lineWords(
  line: MyTripVM["lines"][number],
  trip: MyTripVM
): { label: string; sub: string | null } {
  if (line.kind !== "CHARTER") return { label: line.label, sub: null };
  const boat =
    trip.boats.find((b) => b.tripBoatId === line.tripBoatId) ??
    (trip.boats.length === 1 ? trip.boats[0] : undefined);
  if (!boat) return { label: line.label, sub: null };
  const length = lengthWords(boat.startsAt, boat.endsAt);
  return { label: "Charter", sub: length ? `${boat.name} · ${length}` : boat.name };
}

function Line({ label, sub, cents }: { label: string; sub?: ReactNode; cents: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="min-w-0 text-[15px] text-slate-700">
        {label}
        {sub ? <span className="block text-[13px] text-slate-500">{sub}</span> : null}
      </dt>
      <dd className="text-[15px] tabular-nums text-slate-800">{formatCents(cents)}</dd>
    </div>
  );
}
