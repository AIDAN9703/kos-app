"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { cn, formatDate } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { localDate, type LocalDate } from "@/shared/domain/local-time";
import type { ChipTone } from "@/features/owner-dashboard/owner-presentation";
import { PAYOUT_METHOD_LABELS } from "@/features/owner-accounts/owner-accounts.constants";
import type { AdminOwnerPayouts, TripBoatRef } from "@/features/owner-accounts/owner-accounts.types";
import { UseSuggestedPayButton } from "@/features/money/components/UseSuggestedPayButton";
import type { ReportFigures } from "@/features/money/money.types";
import {
  linePayoutOn,
  payoutDayLabel,
  payoutLineWords,
  type AdminPayoutWords,
} from "../domain/admin-payout-words";
import { voidOwnerPayoutAction } from "../owner-payouts.actions";
import type { OwnerPayoutSetup, PayoutLine, PayoutRecord } from "../payout.types";
import { MarkSentButton } from "./MarkSentButton";

const money = (cents: number) => formatCentsAsCurrency(cents);
const tripDate = (ref: { startsAt: Date; timezone: string }) =>
  formatBoatLocal(ref.startsAt, ref.timezone, "EEE, MMM d");

const TONE: Record<ChipTone, string> = {
  success: "bg-success-soft text-success ring-success/25",
  info: "bg-info-soft text-info ring-info/25",
  warning: "bg-warning-soft text-warning ring-warning/25",
  destructive: "bg-destructive-soft text-destructive ring-destructive/25",
  muted: "bg-glass-inset text-muted-foreground ring-glass-border",
};

/** A history row's status in the payout words (PORTALS 8.7, admin column). */
const STATUS: Record<PayoutRecord["status"], { label: string; tone: ChipTone }> = {
  PAID: { label: "Paid", tone: "success" },
  HELD: { label: "Held in their Stripe", tone: "info" },
  PENDING: { label: "In flight", tone: "info" },
  FAILED: { label: "Failed", tone: "destructive" },
  REVERSED: { label: "Reversed", tone: "muted" },
};
const ROWS_SHOWN = 8;
const chip = "rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset whitespace-nowrap";

/** Not on its way to the owner yet: what Mark sent can cover. */
const leftToPay = (l: PayoutLine) => Math.max(0, l.position.uncoveredCents);

function Chip({ tone, wrap, children }: { tone: ChipTone; wrap?: boolean; children: React.ReactNode }) {
  return <span className={cn(chip, TONE[tone], wrap && "whitespace-normal")}>{children}</span>;
}

function TripLabel({ ref_, fallback }: { ref_: TripBoatRef | undefined; fallback: string }) {
  if (!ref_) return <span className="text-muted-foreground">{fallback}</span>;
  return (
    <>
      <Link href={`/admin/trips/${ref_.tripId}`} className="font-medium text-foreground hover:underline">
        {ref_.boatName}
      </Link>
      <span className="text-muted-foreground"> · {ref_.tripRef}</span>
    </>
  );
}

interface Row {
  line: PayoutLine;
  words: AdminPayoutWords | null;
  payoutOn: LocalDate | null;
}

/**
 * The next payout that's coming: the soonest day, today or later, owner pay
 * goes out (set, held, releasing or Zelle due), and what goes out that day.
 * Null with none. A Zelle already late is its own row, with Mark sent.
 */
function nextPayout(rows: readonly Row[], now: Date): { on: LocalDate; cents: number } | null {
  const coming = rows.filter(
    (r) =>
      r.payoutOn &&
      r.payoutOn >= localDate(now, r.line.timezone) &&
      r.words &&
      ["SET", "HELD", "RELEASES", "ZELLE_DUE"].includes(r.words.key)
  );
  const on = coming.map((r) => r.payoutOn as LocalDate).sort()[0];
  if (!on) return null;
  const cents = coming
    .filter((r) => r.payoutOn === on)
    .reduce((n, r) => n + Math.max(0, r.line.position.unpaidCents), 0);
  return cents > 0 ? { on, cents } : null;
}

/**
 * The owner face's Money (PORTALS 9.7): the next payout, then a row per trip
 * boat whose pay is still in play, each in the payout words (8.7), then the
 * payouts so far. A Zelle that's due has Mark sent (the one Zelle dialog);
 * pay waiting on a decision has Use $480 and Set. Direct deposit goes out on
 * its own. A payout recorded by mistake is voided with a correcting row: the
 * history keeps both. Every owner's list of what's due lives in Money > To
 * pay.
 *
 * KOS fleet isn't paid out: its Money is "Kept by KOS", what KOS keeps on
 * fleet boats this month (Money > Report's KOS fleet column).
 */
export function OwnerPayoutsPanel({
  ownerName,
  isHouse,
  setup,
  payouts,
  keptByKos,
}: {
  accountId: string;
  ownerName: string;
  isHouse: boolean;
  setup: OwnerPayoutSetup;
  payouts: AdminOwnerPayouts;
  /** KOS fleet only: this month's Report column for fleet boats. */
  keptByKos?: { month: string; fleet: ReportFigures } | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [voiding, setVoiding] = useState<PayoutRecord | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const now = new Date();
  const refs = payouts.tripBoats;
  const ended = (l: PayoutLine) => l.endsAt.getTime() <= now.getTime();
  // KOS fleet isn't paid out (recordOwnerPayout refuses it), so its boats' lines aren't listed.
  const rows: Row[] = (isHouse ? [] : payouts.lines)
    .filter((l) => l.hold !== "NOT_BOOKED")
    .map((line) => {
      const mine = payouts.history.filter((p) => p.tripBoatId === line.tripBoatId);
      const paidToYou = mine
        .filter((p) => p.status === "PAID")
        .reduce((n, p) => n + p.amountCents - p.reversedCents, 0);
      return {
        line,
        words: payoutLineWords(
          line,
          mine.map((p) => ({ ...p, isCorrection: p.voidsPayoutId !== null || p.voidedBy !== null })),
          now,
          paidToYou
        ),
        payoutOn: line.hold === null ? linePayoutOn(line, now) : null,
      };
    })
    .filter((r) => r.words !== null)
    .sort((a, b) => a.line.startsAt.getTime() - b.line.startsAt.getTime());
  const shownRows = showAllRows ? rows : rows.slice(0, ROWS_SHOWN);
  const next = nextPayout(rows, now);
  const history = showAll ? payouts.history : payouts.history.slice(0, ROWS_SHOWN);

  function voidPayout() {
    if (!voiding) return;
    startTransition(async () => {
      const result = await voidOwnerPayoutAction({ payoutId: voiding.id, reason: voidReason });
      if (!result.success) {
        if (result.fieldErrors) {
          setVoidError(result.fieldErrors.reason?.[0] ?? "Check the reason.");
          return;
        }
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        router.refresh();
        return;
      }
      toast({ title: result.message ?? "Payout voided." });
      setVoiding(null);
      router.refresh();
    });
  }

  const voidable = (p: PayoutRecord) =>
    p.status === "PAID" &&
    (p.method === "ZELLE" || p.method === "OUTSIDE_APP") &&
    p.voidsPayoutId === null &&
    p.voidedBy === null;

  return (
    // How they're paid is in the face's header and Details, so it isn't repeated here.
    <GlassPanel title={isHouse ? "Kept by KOS" : "Money"}>
      {isHouse ? (
        keptByKos ? (
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-sm text-muted-foreground">
              <span className="text-2xl font-semibold tabular-nums text-foreground">
                {money(keptByKos.fleet.kosKeepsCents)}
              </span>{" "}
              KOS keeps on fleet boats this month · {keptByKos.fleet.trips}{" "}
              {keptByKos.fleet.trips === 1 ? "trip" : "trips"}
            </p>
            <Link
              href={`/admin/money?tab=report&month=${keptByKos.month}`}
              className="text-sm font-semibold text-foreground hover:underline"
            >
              Open the report
            </Link>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">KOS fleet isn&apos;t paid out: what its boats earn stays with KOS.</p>
        )
      ) : (
        <>
          {next ? (
            <p className="text-sm text-muted-foreground">
              Next payout{" "}
              <span className="font-semibold tabular-nums text-foreground">{money(next.cents)}</span> ·{" "}
              {payoutDayLabel(next.on)}
            </p>
          ) : null}
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to pay {ownerName} right now.</p>
          ) : (
            <ul className="-mx-5 divide-y divide-glass-border border-y border-glass-border">
              {shownRows.map(({ line, words }) => {
                const ref = refs[line.tripBoatId];
                const zelleDue = !line.autoPaid && ended(line) && line.hold === null && leftToPay(line) > 0;
                const suggested = words?.key === "DECIDE" ? line.suggestedAfterCancelCents : null;
                return (
                  <li key={line.tripBoatId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="truncate">
                        <TripLabel ref_={ref} fallback={line.boatName} />
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span>{tripDate(line)}</span>
                        {words ? (
                          <Chip tone={words.tone} wrap>
                            {words.text}
                          </Chip>
                        ) : null}
                      </p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-foreground">
                      {money(line.position.owedCents)}
                    </span>
                    {zelleDue ? (
                      <MarkSentButton
                        className="h-9 px-4"
                        target={{
                          ownerAccountId: line.ownerAccountId,
                          ownerName,
                          tripBoatId: line.tripBoatId,
                          tripLabel: `${ref?.tripRef ?? line.tripRef} · ${line.boatName}, ${tripDate(line)}`,
                          zelleContact: setup.zelleContact,
                          amountCents: leftToPay(line),
                        }}
                      />
                    ) : words?.key === "DECIDE" ? (
                      <span className="flex items-center gap-2">
                        <Button asChild variant="glass" className="h-9 border-0 px-4 font-semibold">
                          <Link href={`/admin/trips/${line.tripId}`}>Set</Link>
                        </Button>
                        {suggested !== null ? (
                          <UseSuggestedPayButton
                            className="h-9 px-4"
                            tripId={line.tripId}
                            tripBoatId={line.tripBoatId}
                            cents={suggested}
                          />
                        ) : null}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length > ROWS_SHOWN ? (
            <button
              type="button"
              onClick={() => setShowAllRows(!showAllRows)}
              className="justify-self-start text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              {showAllRows ? "Show fewer" : `Show all ${rows.length}`}
            </button>
          ) : null}
        </>
      )}

      {payouts.history.length > 0 ? (
        <div className="grid grid-cols-1 gap-2">
          <p className="text-xs font-medium text-muted-foreground">Payouts</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <tbody className="divide-y divide-glass-border">
                {history.map((p) => {
                  const net = p.status === "REVERSED" ? p.amountCents : p.amountCents - p.reversedCents;
                  return (
                    <tr key={p.id}>
                      <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatDate(p.paidAt ?? p.createdAt)}
                      </td>
                      <td className="py-2 pr-3">
                        <span className="block truncate">
                          <TripLabel ref_={refs[p.tripBoatId]} fallback="A trip" />
                        </span>
                        {p.reference ? (
                          <span className="block text-xs text-muted-foreground">{p.reference}</span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 text-right font-medium text-foreground tabular-nums">
                        {money(net)}
                        {p.reversedCents > 0 && p.status !== "REVERSED" ? (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {money(p.reversedCents)} reversed
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground">
                        {PAYOUT_METHOD_LABELS[p.method]}
                      </td>
                      <td className="py-2 pr-3">
                        {p.voidsPayoutId !== null ? (
                          <Chip tone="muted">Correction</Chip>
                        ) : p.voidedBy !== null ? (
                          <Chip tone="muted">Voided</Chip>
                        ) : (
                          <Chip tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Chip>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        {voidable(p) ? (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => {
                              setVoidReason("");
                              setVoidError(null);
                              setVoiding(p);
                            }}
                            className="text-xs font-semibold text-muted-foreground hover:text-destructive disabled:opacity-50"
                          >
                            Void
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {payouts.history.length > ROWS_SHOWN ? (
            <button
              type="button"
              onClick={() => setShowAll(!showAll)}
              className="justify-self-start text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              {showAll ? "Show fewer" : `Show all ${payouts.history.length}`}
            </button>
          ) : null}
        </div>
      ) : null}

      <Dialog open={voiding !== null} onOpenChange={(o) => !o && setVoiding(null)}>
        <DialogContent>
          <form
            className="grid grid-cols-1 gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              voidPayout();
            }}
          >
            <DialogHeader>
              <DialogTitle>Void this payout?</DialogTitle>
              <DialogDescription>
                {voiding
                  ? `${money(voiding.amountCents)} by ${PAYOUT_METHOD_LABELS[voiding.method]}, recorded ${formatDate(voiding.paidAt ?? voiding.createdAt)}.`
                  : null}{" "}
                A correcting row takes it back. Nothing is deleted, so the history shows both, and the trip shows as
                owed again.
              </DialogDescription>
            </DialogHeader>
            <label className="grid grid-cols-1 gap-1.5 text-sm">
              <span className="text-muted-foreground">Why</span>
              <Textarea
                id="void-reason"
                rows={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Recorded twice, wrong trip, the Zelle bounced…"
                maxLength={500}
              />
              {voidError ? <span className="text-xs text-destructive">{voidError}</span> : null}
            </label>
            <DialogFooter>
              <Button
                type="button"
                variant="glass"
                className="border-0"
                onClick={() => setVoiding(null)}
                disabled={pending}
              >
                Keep it
              </Button>
              <Button type="submit" variant="destructive" className="rounded-full" disabled={pending}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : null}
                Void payout
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </GlassPanel>
  );
}
