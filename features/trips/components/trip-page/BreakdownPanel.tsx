"use client";

import { useState } from "react";
import { Check, Copy, Loader2, Send } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { RecordPaymentDialog } from "@/features/payments/components/staff/RecordPaymentDialog";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { formatCents } from "@/shared/money/cents";
import {
  extendQuoteHoldAction,
  sendQuoteAction,
  setPaymentScheduleAction,
} from "../../trip.actions";
import { BUSY_KIND_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { MoneyGroup, MoneyRow } from "./fields";
import { activeBoats, pageRights } from "./trip-page-rules";
import { useTripRunner } from "./TripRunner";

const HOLD_CHOICES = [24, 48, 72, 168];

function localWhen(at: Date, timezone: string): string {
  return formatInTimeZone(at, timezone, "EEE, MMM d 'at' h:mm a zzz");
}

/** "2026-10-30" → "Fri, Oct 30". */
function localDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return formatInTimeZone(new Date(Date.UTC(y, m - 1, d, 12)), "UTC", "EEE, MMM d");
}

/**
 * What the guest is asked to pay, read-only, top to bottom: each boat's
 * lines, the trip's own, the service fee, the total, then what's paid and
 * what's left, the deposit and due date, and the hold on the dates. The
 * price is changed from Edit trip on the left. Under it, sending the quote
 * (the guest pays from their trip page).
 */
export function BreakdownPanel({ trip }: { trip: TripPageVM }) {
  const m = trip.money;
  const rights = pageRights(trip);
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const [recording, setRecording] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const boats = activeBoats(trip);
  const many = boats.length > 1;
  const linesOf = (tripBoatId: string | null) =>
    trip.lines.filter(
      (l) =>
        l.tripBoatId === tripBoatId &&
        l.kind !== "SERVICE_FEE" &&
        l.kind !== "TAX" &&
        l.kind !== "REFUND_CREDIT"
    );
  const tripLevel = linesOf(null);
  const fee = trip.lines.filter((l) => l.kind === "SERVICE_FEE");
  const tax = trip.lines.filter((l) => l.kind === "TAX");
  const credits = trip.lines.filter((l) => l.kind === "REFUND_CREDIT");
  const priced = trip.lines.length > 0;
  const lineLabel = (l: TripPageVM["lines"][number]) =>
    l.quantity > 1 ? `${l.label} × ${l.quantity}` : l.label;

  return (
    <GlassPanel
      title="Breakdown"
      className="gap-4"
      aside={
        trip.viewer.canRecordPayments && rights.canEdit && trip.stage !== "LOST" ? (
          <Button
            size="sm"
            className="h-8 shrink-0 rounded-full border-0 bg-success px-3.5 font-semibold text-success-foreground hover:bg-success/85"
            onClick={() => setRecording(true)}
          >
            Record payment
          </Button>
        ) : null
      }
    >
      <div className="space-y-5 text-sm">
        {!priced ? (
          <p className="text-muted-foreground">
            Not priced yet.
            {rights.canPrice ? " Price it from Edit trip, or let the boat's rates do it." : ""}
          </p>
        ) : (
          <>
            {boats.map((b) => {
              const lines = linesOf(b.tripBoatId);
              if (lines.length === 0) return null;
              return (
                <MoneyGroup key={b.tripBoatId} label={many ? b.boatName : "Charter"}>
                  {lines.map((l) => (
                    <MoneyRow key={l.id} label={lineLabel(l)} value={formatCents(l.amountCents)} />
                  ))}
                </MoneyGroup>
              );
            })}
            {tripLevel.length > 0 ? (
              <MoneyGroup label="Extras">
                {tripLevel.map((l) => (
                  <MoneyRow
                    key={l.id}
                    label={lineLabel(l)}
                    value={formatCents(l.amountCents)}
                    tone={l.kind === "DISCOUNT" ? "success" : undefined}
                  />
                ))}
              </MoneyGroup>
            ) : null}
            <MoneyGroup>
              {fee.map((l) => (
                <MoneyRow
                  key={l.id}
                  label={`Service fee (${(trip.terms.serviceFeeBps / 100).toFixed(2)}%)`}
                  value={formatCents(l.amountCents)}
                  muted
                />
              ))}
              {tax.map((l) => (
                <MoneyRow key={l.id} label={l.label} value={formatCents(l.amountCents)} muted />
              ))}
              {credits.map((l) => (
                <MoneyRow key={l.id} label={l.label} value={formatCents(l.amountCents)} muted />
              ))}
              <MoneyRow label="Total" value={formatCents(m.totalCents)} strong />
            </MoneyGroup>
          </>
        )}

        <MoneyGroup>
          <MoneyRow
            label="Paid"
            value={formatCents(m.paidCents)}
            tone={m.paidCents > 0 ? "success" : undefined}
            hint={m.refundedCents > 0 ? `After ${formatCents(m.refundedCents)} refunded` : undefined}
          />
          {m.clearingCents > 0 ? (
            <MoneyRow label="Bank payment clearing" value={formatCents(m.clearingCents)} tone="info" />
          ) : null}
          {m.refundDueCents > 0 ? (
            <MoneyRow label="Refund due" value={formatCents(m.refundDueCents)} tone="destructive" strong />
          ) : trip.stage === "LOST" || trip.stage === "CANCELLED" || (!priced && m.paidCents <= 0) ? null : (
            <MoneyRow
              label={m.balanceCents > 0 ? (m.overdue ? "Balance overdue" : "Balance due") : "Balance"}
              value={m.balanceCents > 0 ? formatCents(m.balanceCents) : "Settled"}
              tone={m.balanceCents > 0 ? (m.overdue ? "destructive" : "warning") : "success"}
              strong
            />
          )}
        </MoneyGroup>

        {priced && trip.stage !== "LOST" && trip.stage !== "CANCELLED" ? (
          <div className="space-y-1.5 text-xs text-muted-foreground">
            <p>
              {trip.stage === "REQUESTED" || trip.stage === "QUOTED"
                ? // From the due date (or with a 100% deposit) it takes the whole price (rule 8.1).
                  m.requiredToReserveCents >= m.totalCents
                  ? "The guest pays in full to book. "
                  : `A ${trip.terms.depositBps / 100}% deposit (${formatCents(m.depositCents)}) books it before the due date. `
                : ""}
              {m.dueDate && m.balanceCents > 0 ? `The balance is due ${localDay(m.dueDate)}.` : ""}
              {m.dueDate && m.balanceCents > 0 && trip.terms.balanceDueOn ? " (Due date set by staff.)" : ""}
            </p>
            {trip.payLaterReason ? (
              <p className="text-foreground">Pays later: {trip.payLaterReason}</p>
            ) : null}
            {isAdmin ? (
              <button
                type="button"
                className="text-primary-strong hover:underline"
                onClick={() => setScheduling(true)}
              >
                Change the deposit or due date
              </button>
            ) : null}
          </div>
        ) : null}

        {trip.hold ? <HoldLine trip={trip} canExtend={rights.editOpen} /> : null}

        {rights.editOpen ? <SendToGuest trip={trip} /> : null}
      </div>

      {recording ? (
        <RecordPaymentDialog trip={trip} open={recording} onOpenChange={setRecording} />
      ) : null}
      {scheduling ? <ScheduleDialog trip={trip} onClose={() => setScheduling(false)} /> : null}
    </GlassPanel>
  );
}

function HoldLine({ trip, canExtend }: { trip: TripPageVM; canExtend: boolean }) {
  const run = useTripRunner();
  const [hours, setHours] = useState("24");
  const [busy, setBusy] = useState(false);
  const hold = trip.hold!;
  const isQuoteHold = hold.kind === "QUOTE_HOLD" || hold.kind === "CHECKOUT_HOLD";

  async function extend() {
    setBusy(true);
    await run(() => extendQuoteHoldAction({ tripId: trip.tripId, hours: Number(hours) }));
    setBusy(false);
  }

  return (
    <div className="space-y-2 rounded-xl bg-glass-inset p-3 text-xs">
      <p className="text-foreground">
        <span className="font-medium">{BUSY_KIND_LABELS[hold.kind]}</span>
        {hold.expiresAt ? (
          <span className="text-muted-foreground">
            {trip.nextStep.code === "EXTEND_HOLD" ? " ran out " : " until "}
            {localWhen(hold.expiresAt, trip.timezone)}
          </span>
        ) : (
          <span className="text-muted-foreground"> · the dates are held</span>
        )}
      </p>
      {canExtend && trip.stage === "QUOTED" && isQuoteHold ? (
        <div className="flex items-center gap-2">
          <Select value={hours} onValueChange={setHours}>
            <SelectTrigger className="h-8 w-32 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HOLD_CHOICES.map((h) => (
                <SelectItem key={h} value={String(h)}>
                  {h < 48 ? `${h} more hours` : `${h / 24} more days`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="glass"
            size="sm"
            className="h-8 border-0 px-3 text-xs"
            onClick={() => void extend()}
            disabled={busy}
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : "Extend the hold"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Send the guest their trip link: the quote (Requested), again (Quoted), or
 * a reminder of what's left on a booked trip. Sending holds the dates.
 */
function SendToGuest({ trip }: { trip: TripPageVM }) {
  const run = useTripRunner();
  const quoting = trip.stage === "REQUESTED" || trip.stage === "QUOTED";
  const [email, setEmail] = useState(Boolean(trip.customer.email));
  const [sms, setSms] = useState(false);
  const [holdHours, setHoldHours] = useState(String(trip.terms.quoteHoldHours));
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const canText = Boolean(trip.customer.phone) && trip.customer.smsConsent;

  async function send() {
    setBusy(true);
    await run((ack) =>
      sendQuoteAction({
        tripId: trip.tripId,
        email,
        sms: sms && canText,
        holdHours: Number(holdHours),
        acknowledgeWarnings: ack,
      })
    );
    setBusy(false);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/profile/trips/${trip.tripId}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <div className="space-y-3 border-t border-glass-border pt-4">
      {quoting ? (
        <>
          <p className="text-xs text-muted-foreground">
            {trip.stage === "REQUESTED"
              ? "Send the quote: the guest gets a link to their trip, signs in with their email and pays the deposit or the whole trip there."
              : "Send the link again. It holds the dates again from now."}
          </p>
          <div className="space-y-2">
            <label className="flex items-center gap-2.5">
              <Checkbox
                checked={email}
                onCheckedChange={(c) => setEmail(c === true)}
                disabled={!trip.customer.email}
              />
              <span>Email{trip.customer.email ? ` ${trip.customer.email}` : " (no email on file)"}</span>
            </label>
            <label className="flex items-start gap-2.5">
              <Checkbox
                checked={sms && canText}
                onCheckedChange={(c) => setSms(c === true)}
                disabled={!canText}
                className="mt-0.5"
              />
              <span>
                Text{trip.customer.phone ? ` ${trip.customer.phone}` : ""}
                {!canText ? (
                  <span className="block text-xs text-muted-foreground">
                    {trip.customer.phone
                      ? "They haven't agreed to texts."
                      : "No phone on file."}
                  </span>
                ) : null}
              </span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={holdHours} onValueChange={setHoldHours}>
              <SelectTrigger className="h-9 w-40 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[...new Set([trip.terms.quoteHoldHours, ...HOLD_CHOICES])]
                  .sort((a, b) => a - b)
                  .map((h) => (
                    <SelectItem key={h} value={String(h)}>
                      Hold the dates {h < 48 ? `${h} hours` : `${h / 24} days`}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <Button
              className="h-9 gap-1.5 rounded-full px-4"
              onClick={() => void send()}
              disabled={busy || (!email && !(sms && canText)) || trip.money.totalCents <= 0}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              {trip.stage === "REQUESTED" ? "Send quote" : "Send again"}
            </Button>
          </div>
          {trip.money.totalCents <= 0 ? (
            <p className="text-xs text-warning">Price the trip before sending it.</p>
          ) : null}
        </>
      ) : trip.money.balanceCents > 0 ? (
        <p className="text-xs text-muted-foreground">
          The guest pays what&apos;s left from their trip page.
        </p>
      ) : null}
      <Button
        variant="glass"
        size="sm"
        className="h-8 gap-1.5 border-0 px-3 text-xs"
        onClick={() => void copyLink()}
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied ? "Copied" : "Copy the guest's trip link"}
      </Button>
    </div>
  );
}

/** The trip's deposit and due date (trip:set-schedule, admins). */
function ScheduleDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const [deposit, setDeposit] = useState(String(trip.terms.depositBps / 100));
  const [dueOn, setDueOn] = useState(trip.terms.balanceDueOn ?? "");
  const [busy, setBusy] = useState(false);
  const pct = Number(deposit);
  const valid = Number.isFinite(pct) && pct >= 0 && pct <= 100;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    const r = await run(() =>
      setPaymentScheduleAction({
        tripId: trip.tripId,
        depositBps: Math.round(pct * 100),
        balanceDueOn: dueOn || null,
      })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Payment schedule</DialogTitle>
            <DialogDescription>
              The deposit reserves the trip until the due date; from then the whole balance is
              due. By default the balance is due {trip.terms.balanceDueDays} days before the trip.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Deposit (%)</Label>
              <Input
                inputMode="decimal"
                value={deposit}
                onChange={(e) => setDeposit(e.target.value)}
                aria-invalid={!valid}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Balance due on</Label>
              <Input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
              <p className="text-xs text-muted-foreground">Blank follows the default.</p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="glass" className="border-0" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" className="rounded-full px-5" disabled={busy || !valid}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
