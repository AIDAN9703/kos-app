"use client";

import { useState } from "react";
import { ExternalLink, MoreHorizontal } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { ClassifyRefundDialog } from "@/features/payments/components/staff/ClassifyRefundDialog";
import { CorrectPaymentDialog } from "@/features/payments/components/staff/CorrectPaymentDialog";
import { RefundDialog } from "@/features/payments/components/staff/RefundDialog";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { MANUAL_PAYMENT_METHODS, type CheckoutOption } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { PAYMENT_METHOD_LABELS, REFUND_REASON_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { Chip } from "./fields";
import { pageRights } from "./trip-page-rules";

type Payment = TripPageVM["payments"][number];
type Refund = Payment["refunds"][number];

const OPTION_WORDS: Record<CheckoutOption, string> = {
  DEPOSIT: "Deposit",
  FULL: "Full payment",
  BALANCE: "Balance",
};

const REFUND_STATUS_WORDS: Record<Refund["status"], string | null> = {
  PENDING: "Pending",
  SUCCEEDED: null,
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

/**
 * The money that moved: each payment, with its refunds and any dispute under
 * it. Refund and correct live on the payment they belong to; a refund made
 * in the Stripe Dashboard waits here for a decision.
 */
export function PaymentsPanel({ trip }: { trip: TripPageVM }) {
  const [dialog, setDialog] = useState<
    | { kind: "refund"; payment: Payment }
    | { kind: "correct"; payment: Payment }
    | { kind: "classify"; refund: Refund }
    | null
  >(null);
  if (trip.payments.length === 0) return null;
  const rights = pageRights(trip);

  return (
    <GlassPanel title="Payments" className="gap-3">
      <ul className="space-y-3">
        {trip.payments.map((p) => {
          const manual =
            p.method !== null && (MANUAL_PAYMENT_METHODS as readonly string[]).includes(p.method);
          const canRefund = trip.viewer.canRefund && rights.canEdit && p.state === "SUCCEEDED" && p.refundableCents > 0;
          const canCorrect =
            trip.viewer.canRefund && rights.canEdit && p.state === "SUCCEEDED" && manual && p.refunds.length === 0;
          const what = [
            p.method ? PAYMENT_METHOD_LABELS[p.method] : "Payment",
            p.checkoutOption ? OPTION_WORDS[p.checkoutOption] : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li key={p.id} className="space-y-2 rounded-xl bg-glass-inset p-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {what}
                    {p.state === "PROCESSING" ? <Chip>Clearing</Chip> : null}
                    {p.state === "FAILED" ? <Chip tone="destructive">Failed</Chip> : null}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    {p.receivedAt ? (
                      <span className="tabular-nums">
                        {formatInTimeZone(p.receivedAt, trip.timezone, "MMM d, yyyy")}
                      </span>
                    ) : null}
                    {p.reference ? <span>· {p.reference}</span> : null}
                    {p.recordedBy ? <span>· recorded by {p.recordedBy}</span> : null}
                    {p.stripeFeeCents !== null ? <span>· Stripe fee {formatCents(p.stripeFeeCents)}</span> : null}
                    {p.stripeUrl ? (
                      <a
                        href={p.stripeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-primary-strong hover:underline"
                      >
                        Stripe <ExternalLink className="size-3" />
                      </a>
                    ) : null}
                  </p>
                  {p.note ? <p className="mt-1 text-xs text-foreground/80">{p.note}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="font-semibold tabular-nums">{formatCents(p.amountCents)}</span>
                  {canRefund || canCorrect ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 rounded-full text-muted-foreground"
                          aria-label="Payment actions"
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="rounded-xl">
                        {canRefund ? (
                          <DropdownMenuItem onSelect={() => setDialog({ kind: "refund", payment: p })}>
                            Refund
                          </DropdownMenuItem>
                        ) : null}
                        {canCorrect ? (
                          <DropdownMenuItem onSelect={() => setDialog({ kind: "correct", payment: p })}>
                            Correct a mistake
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </div>
              </div>

              {p.refunds.map((r) => {
                const status = REFUND_STATUS_WORDS[r.status];
                return (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-glass-border pt-2 text-xs"
                  >
                    <span className="min-w-0">
                      <span className="font-medium text-foreground">
                        {r.kind === "CORRECTION" ? "Corrected" : "Refund"}
                      </span>
                      <span className="text-muted-foreground">
                        {r.kind === "REFUND" ? ` · ${REFUND_REASON_LABELS[r.reason]}` : ""}
                        {r.kind === "REFUND" && r.creditCents > 0
                          ? ` · lowered the price by ${formatCents(r.creditCents)}`
                          : r.kind === "REFUND"
                            ? " · price unchanged"
                            : ""}
                        {r.decidedBy ? ` · ${r.decidedBy}` : ""}
                        {r.note ? ` · ${r.note}` : ""}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      {status ? <Chip tone={r.status === "PENDING" ? "neutral" : "destructive"}>{status}</Chip> : null}
                      {r.needsReview ? (
                        trip.viewer.canRefund && rights.canEdit ? (
                          <Button
                            variant="glass"
                            size="sm"
                            className="h-7 border-0 px-2.5 text-xs"
                            onClick={() => setDialog({ kind: "classify", refund: r })}
                          >
                            Decide
                          </Button>
                        ) : (
                          <Chip tone="warning">To review</Chip>
                        )
                      ) : null}
                      <span className="font-semibold tabular-nums text-foreground">
                        − {formatCents(r.amountCents)}
                      </span>
                    </span>
                  </div>
                );
              })}

              {p.disputes.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-destructive-soft px-2.5 py-1.5 text-xs"
                >
                  <span className="text-foreground">
                    {d.status === "OPEN" ? "Disputed by the guest" : d.status === "WON" ? "Dispute won" : "Dispute lost"}
                    {d.reason ? ` · ${d.reason.replaceAll("_", " ")}` : ""}
                    {d.status === "OPEN" && d.evidenceDueAt
                      ? ` · answer by ${formatInTimeZone(d.evidenceDueAt, trip.timezone, "MMM d")}`
                      : ""}
                  </span>
                  <span className="font-semibold tabular-nums">{formatCents(d.amountCents)}</span>
                </div>
              ))}
            </li>
          );
        })}
      </ul>

      {dialog?.kind === "refund" ? (
        <RefundDialog trip={trip} payment={dialog.payment} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "correct" ? (
        <CorrectPaymentDialog trip={trip} payment={dialog.payment} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "classify" ? (
        <ClassifyRefundDialog trip={trip} refund={dialog.refund} onClose={() => setDialog(null)} />
      ) : null}
    </GlassPanel>
  );
}
