"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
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
import { ToneChip } from "@/features/owner-dashboard/components/ToneChip";
import { dayWords } from "@/features/trips/components/shared/when-words";
import type { ChipTone } from "@/features/owner-dashboard/owner-presentation";
import { PAYOUT_METHOD_LABELS } from "@/features/owner-accounts/owner-accounts.constants";
import type {
  AdminOwnerPayouts,
  TripBoatRef,
} from "@/features/owner-accounts/owner-accounts.types";
import { UseSuggestedPayButton } from "@/features/money/components/UseSuggestedPayButton";
import type { ReportFigures } from "@/features/money/money.types";
import {
  linePayoutOn,
  payoutDayLabel,
  payoutLineWords,
  type AdminPayoutWords,
} from "../domain/admin-payout-words";
import { toReleaseCents } from "../domain/release";
import { voidOwnerPayoutAction } from "../owner-payouts.actions";
import type { OwnerPayoutSetup, PayoutLine, PayoutRecord } from "../payout.types";
import { ApprovePayoutButton } from "./ApprovePayoutButton";
import { MarkSentButton } from "./MarkSentButton";
import { ReleasePayButton } from "./ReleasePayButton";

const money = (cents: number) => formatCentsAsCurrency(cents);
/** Payouts are recorded on KOS's home clock. */
const HOME_ZONE = "America/New_York";

const tripDate = (ref: { startsAt: Date; timezone: string }) =>
  formatBoatLocal(ref.startsAt, ref.timezone, "EEE, MMM d");

/** A history row's status in the payout words (PORTALS 8.7, admin column). */
const STATUS: Record<PayoutRecord["status"], { label: string; tone: ChipTone }> = {
  PAID: { label: "Paid", tone: "success" },
  HELD: { label: "Held in their Stripe", tone: "info" },
  PENDING: { label: "In flight", tone: "info" },
  FAILED: { label: "Failed", tone: "destructive" },
  REVERSED: { label: "Reversed", tone: "muted" },
};
const ROWS_SHOWN = 8;

/** Not on its way to the owner yet: what Mark sent can cover. */
const leftToPay = (l: PayoutLine) => Math.max(0, l.position.uncoveredCents);

/** Show all / Show fewer under a list, the same glass pill as Today's "+3 more". */
function ShowAll({ all, count, onToggle }: { all: boolean; count: number; onToggle: () => void }) {
  return (
    <Button type="button" variant="glass" size="pill-sm" onClick={onToggle} className="self-start">
      {all ? "Show fewer" : `Show all ${count}`}
    </Button>
  );
}

function TripLabel({ ref_, fallback }: { ref_: TripBoatRef | undefined; fallback: string }) {
  if (!ref_) return <span className="text-muted-foreground">{fallback}</span>;
  // The trip number first, as on Money > To pay, so a long boat name can't cut it off on a phone.
  return (
    <Link href={`/admin/trips/${ref_.tripId}`} className="hover:underline">
      <span className="font-medium text-foreground">{ref_.tripRef}</span>
      <span className="text-muted-foreground"> · {ref_.boatName}</span>
    </Link>
  );
}

interface Row {
  line: PayoutLine;
  words: AdminPayoutWords | null;
  payoutOn: LocalDate | null;
}

/**
 * The next payout that's coming: the soonest day, today or later, owner pay
 * goes out (set, held, released or Zelle due), and what goes out that day.
 * Null with none. A Zelle already late is its own row, with Mark sent;
 * direct deposit not released yet has no day.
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
 * The owner face's Money (PORTALS 9.7): a new or changed Zelle or bank
 * waiting for approval, with Approve (B39); the next payout, then a row per
 * trip boat whose pay is still in play, each in the payout words (8.7), then
 * the payouts so far. Each sum is said once: the next payout only when
 * there's more than one row for it to pick from, and money held in their
 * Stripe or on its way stays on its trip's row above until it lands, so
 * Payouts lists what has left (paid, failed, reversed). A Zelle that's due
 * has Mark sent (the one Zelle dialog); direct deposit to release has
 * Release (B37), once their bank is approved; pay waiting on a decision has
 * Use $480 and Set. A payout recorded by mistake is voided with a
 * correcting row: the history keeps both. Approve, Release, Mark sent and
 * Void are a super admin's (`payouts.canManage`). Every owner's list of
 * what's due lives in Money > To pay.
 *
 * KOS fleet isn't paid out: its Money is "Kept by KOS", what KOS keeps on
 * fleet boats this month (Money > Report's KOS fleet column).
 */
export function OwnerPayoutsPanel({
  ownerAccountId,
  ownerName,
  isHouse,
  setup,
  payouts,
  keptByKos,
}: {
  ownerAccountId: string;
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
          mine.map((p) => ({
            ...p,
            isCorrection: p.voidsPayoutId !== null || p.voidedBy !== null,
          })),
          now,
          paidToYou
        ),
        payoutOn: line.hold === null ? linePayoutOn(line, now) : null,
      };
    })
    .filter((r) => r.words !== null)
    .sort((a, b) => a.line.startsAt.getTime() - b.line.startsAt.getTime());
  const shownRows = showAllRows ? rows : rows.slice(0, ROWS_SHOWN);
  // One row says it all: its words name the day it goes out.
  const next = rows.length > 1 ? nextPayout(rows, now) : null;
  // Held or in flight, a payout is its trip's row above ("Held in their Stripe · releases …").
  const listed = new Set(rows.map((r) => r.line.tripBoatId));
  const sent = payouts.history.filter(
    (p) => !((p.status === "HELD" || p.status === "PENDING") && listed.has(p.tripBoatId))
  );
  const history = showAll ? sent : sent.slice(0, ROWS_SHOWN);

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
    payouts.canManage &&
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
            {/* A muted aside-style link, like the record pages' "All trips". */}
            <Link
              href={`/admin/money?tab=report&month=${keptByKos.month}`}
              className="text-[13px] text-muted-foreground transition-colors hover:text-foreground"
            >
              Open the report
            </Link>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            KOS fleet isn&apos;t paid out: what its boats earn stays with KOS.
          </p>
        )
      ) : (
        <>
          {setup.waiting.length > 0 ? (
            // One message and one button: what waits, and Approve for a super admin.
            <Notice title="Waiting for a super admin's approval" className="text-sm">
              <div className="mt-1 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  {setup.waiting.map((line) => (
                    <p key={line} className="text-muted-foreground">
                      {line}
                    </p>
                  ))}
                  <p className="text-xs text-muted-foreground">Nothing is paid to it until then.</p>
                </div>
                {payouts.canManage ? (
                  <ApprovePayoutButton
                    ownerAccountId={ownerAccountId}
                    ownerName={ownerName}
                    waiting={setup.waiting}
                    seen={{ zelleContact: setup.zelleContact, bankLast4: setup.stripeBankLast4 }}
                    className="max-sm:flex-1"
                  />
                ) : null}
              </div>
            </Notice>
          ) : null}
          {next ? (
            <p className="text-sm text-muted-foreground">
              Next payout{" "}
              <span className="font-semibold tabular-nums text-foreground">
                {money(next.cents)}
              </span>{" "}
              · {payoutDayLabel(next.on, now)}
            </p>
          ) : null}
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to pay {ownerName} right now.</p>
          ) : (
            // A container: the row lays out by the panel's width (half the face on a wide screen), not the screen's.
            // The hairline under the last row only when something follows it.
            <ul className="@container -mx-5 divide-y divide-glass-border border-t border-glass-border not-last:border-b">
              {shownRows.map(({ line, words }) => {
                const ref = refs[line.tripBoatId];
                const zelleDue =
                  payouts.canManage &&
                  !line.autoPaid &&
                  ended(line) &&
                  line.hold === null &&
                  leftToPay(line) > 0;
                const toRelease = payouts.canManage ? toReleaseCents(line) : 0;
                const suggested = words?.key === "DECIDE" ? line.suggestedAfterCancelCents : null;
                const hasActions = zelleDue || toRelease > 0 || words?.key === "DECIDE";
                const label = `${ref?.tripRef ?? line.tripRef} · ${line.boatName}, ${tripDate(line)}`;
                return (
                  // Narrow: the trip and the amount on top, the date and words across the row under
                  // them, the buttons at the bottom (full width on a phone). Wide: the trip over its
                  // words on the left, then the amount, then the buttons.
                  <li
                    key={line.tripBoatId}
                    className={cn(
                      "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 px-5 py-3 @xl:items-center",
                      hasActions && "@xl:grid-cols-[minmax(0,1fr)_auto_auto]"
                    )}
                  >
                    {/* A long boat name takes a second line instead of being cut off. */}
                    <p className="line-clamp-2 min-w-0 text-sm">
                      <TripLabel ref_={ref} fallback={line.boatName} />
                    </p>
                    <span className="text-right text-sm font-semibold tabular-nums text-foreground @xl:row-span-2">
                      {money(line.position.owedCents)}
                    </span>
                    <p className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground @xl:col-span-1 @xl:row-start-2">
                      <span className="tabular-nums">{tripDate(line)}</span>
                      {words ? (
                        // The words can be a sentence ("Held in their Stripe until …"): let it wrap.
                        <ToneChip
                          tone={words.tone}
                          className="h-auto min-h-6 shrink whitespace-normal py-0.5"
                        >
                          {words.text}
                        </ToneChip>
                      ) : null}
                    </p>
                    {hasActions ? (
                      <div className="col-span-2 mt-1.5 flex flex-wrap items-center gap-2 max-sm:*:flex-1 @xl:col-span-1 @xl:col-start-3 @xl:row-span-2 @xl:row-start-1 @xl:mt-0">
                        {zelleDue ? (
                          // A Zelle still to approve can't be paid; with none on file, it's paid another way.
                          !setup.zelleContact || line.payeeApproved ? (
                            <MarkSentButton
                              target={{
                                ownerAccountId: line.ownerAccountId,
                                ownerName,
                                tripBoatId: line.tripBoatId,
                                tripLabel: label,
                                zelleContact: setup.zelleContact,
                                amountCents: leftToPay(line),
                              }}
                            />
                          ) : (
                            <span className="text-xs font-medium text-warning">
                              Approve their Zelle to mark it sent
                            </span>
                          )
                        ) : null}
                        {toRelease > 0 ? (
                          line.bankApproved ? (
                            <ReleasePayButton
                              target={{
                                tripBoatId: line.tripBoatId,
                                ownerName,
                                tripLabel: label,
                                amountCents: toRelease,
                                bankLast4: setup.stripeBankLast4,
                              }}
                            />
                          ) : (
                            <span className="text-xs font-medium text-warning">
                              Approve their bank to release
                            </span>
                          )
                        ) : null}
                        {!zelleDue && toRelease === 0 ? (
                          <>
                            <Button asChild variant="glass" size="pill">
                              <Link href={`/admin/trips/${line.tripId}`}>Set</Link>
                            </Button>
                            {suggested !== null ? (
                              <UseSuggestedPayButton
                                tripId={line.tripId}
                                tripBoatId={line.tripBoatId}
                                cents={suggested}
                              />
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length > ROWS_SHOWN ? (
            <ShowAll
              all={showAllRows}
              count={rows.length}
              onToggle={() => setShowAllRows(!showAllRows)}
            />
          ) : null}
        </>
      )}

      {sent.length > 0 ? (
        <section aria-label="Payouts" className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold text-foreground/85">Payouts</h3>
          {/* Hairline rows like the lines above: the trip and the amount, then when, how and where it stands. */}
          <ul className="-mx-5 divide-y divide-glass-border border-t border-glass-border not-last:border-b">
            {history.map((p) => {
              const net = p.status === "REVERSED" ? p.amountCents : p.amountCents - p.reversedCents;
              return (
                <li
                  key={p.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5 px-5 py-3"
                >
                  <div className="min-w-0 text-sm">
                    <p className="line-clamp-2">
                      <TripLabel ref_={refs[p.tripBoatId]} fallback="A trip" />
                    </p>
                    {p.reference ? (
                      <p className="truncate text-xs text-muted-foreground">{p.reference}</p>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-foreground tabular-nums">
                      {money(net)}
                    </p>
                    {p.reversedCents > 0 && p.status !== "REVERSED" ? (
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {money(p.reversedCents)} reversed
                      </p>
                    ) : null}
                  </div>
                  <div className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      {dayWords(p.paidAt ?? p.createdAt, HOME_ZONE, now)}
                    </span>
                    <span aria-hidden>·</span>
                    <span>{PAYOUT_METHOD_LABELS[p.method]}</span>
                    {p.voidsPayoutId !== null ? (
                      <ToneChip tone="muted">Correction</ToneChip>
                    ) : p.voidedBy !== null ? (
                      <ToneChip tone="muted">Voided</ToneChip>
                    ) : (
                      <ToneChip tone={STATUS[p.status].tone}>{STATUS[p.status].label}</ToneChip>
                    )}
                    {voidable(p) ? (
                      // Void only opens the confirm dialog: quiet here, red there.
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => {
                          setVoidReason("");
                          setVoidError(null);
                          setVoiding(p);
                        }}
                        className="ml-auto inline-flex h-7 items-center rounded-full px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-glass-inset hover:text-destructive disabled:opacity-50"
                      >
                        Void
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {sent.length > ROWS_SHOWN ? (
            <ShowAll all={showAll} count={sent.length} onToggle={() => setShowAll(!showAll)} />
          ) : null}
        </section>
      ) : null}

      <Dialog open={voiding !== null} onOpenChange={(o) => !o && setVoiding(null)}>
        <DialogContent>
          <form
            className="grid grid-cols-1 gap-5"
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
                A correcting row takes it back. Nothing is deleted, so the history shows both, and
                the trip shows as owed again.
              </DialogDescription>
            </DialogHeader>
            <Field label="Why" htmlFor="void-reason" error={voidError}>
              <Textarea
                id="void-reason"
                rows={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Recorded twice, wrong trip, the Zelle bounced…"
                maxLength={500}
                aria-invalid={voidError ? true : undefined}
              />
            </Field>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="glass"
                size="pill"
                onClick={() => setVoiding(null)}
                disabled={pending}
              >
                Keep it
              </Button>
              <Button type="submit" variant="destructive" size="pill" disabled={pending}>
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
