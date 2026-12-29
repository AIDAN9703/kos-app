"use client";

import { Fragment, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Send,
} from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Field } from "@/shared/components/ui/field";
import { BOOKED_STAGES, MANUAL_PAYMENT_METHODS } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import { signedCents } from "@/shared/money/cents";
import { LOW_MARGIN_WORDS } from "@/shared/money/margin";
import type { MoneyCardLine } from "@/shared/money/money-card";
import { extendQuoteHoldAction, sendBalanceLinkAction, sendQuoteAction } from "../../trip.actions";
import { BUSY_KIND_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { codeWaitsWords } from "../shared/code-words";
import { TogglePill } from "../shared/TogglePill";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { dayWords, localDayWords } from "@/shared/domain/when-words";
import { teamTime } from "@/shared/domain/zone";
import { activeBoats, pageRights } from "./trip-page-rules";
import { useTripDialogs } from "./TripDialogs";
import { useTripEditing } from "./TripEditing";
import { useTripRunner } from "./TripRunner";

/**
 * The money card (PORTALS 8.1, 9.3): the trip's money top to bottom, in one
 * card at the top of the right rail. Guest pays (the lines, the total, each
 * payment and what's left), then for admins Where it goes (owner gets,
 * captain and costs, KOS keeps, the broker's commission, Stripe fees, KOS
 * net), the amber line when KOS keeps is under 8%, and the send to the
 * guest (the quote, or the pay link now, ahead of the reminders).
 * Every line says when its money moves (shared/money moneyCard). Owner gets
 * and the costs open their dialog; each payment has ⋯
 * Refund, Correct and, for a card payment, Stripe. On a phone it starts
 * folded to its last line ("Balance due $1,669.04 · Sat Oct 31").
 * The guest's code is a line of its own; what staff should know about it (a
 * charter under its minimum, past its limit) stays in sight when folded.
 */

function MiniButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
    >
      {children}
    </button>
  );
}

/**
 * A narrow rail wraps between words: keep "Oct 17" and "8 hours" whole, so a
 * line never ends on "Oct" with the day under it.
 */
function keepTogether(text: string): string {
  return text
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?=\d)/g, "$1 ")
    .replace(/(\d) (?=[A-Za-z])/g, "$1 ");
}

function Row({
  line,
  action,
  big,
  reserve = true,
  className,
}: {
  line: Pick<MoneyCardLine, "label" | "amountCents" | "detail" | "strong">;
  action?: ReactNode;
  /** KOS net: the bottom line, larger. */
  big?: boolean;
  /** Keep the action column (a ⋯ or a pencil) so amounts line up; false where nothing here can act. */
  reserve?: boolean;
  className?: string;
}) {
  return (
    <li
      className={cn(
        "grid items-start gap-3 py-2 text-sm",
        reserve ? "grid-cols-[minmax(0,1fr)_auto_2rem]" : "grid-cols-[minmax(0,1fr)_auto]",
        line.strong && "mt-1 border-t border-glass-border pt-3 font-semibold",
        className
      )}
    >
      <span className={cn("min-w-0", big && "self-center text-[15px]")}>
        {keepTogether(line.label)}
        {line.detail ? (
          <span className="mt-0.5 block text-[12.5px] font-normal leading-snug text-muted-foreground">
            {keepTogether(line.detail)}
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          "whitespace-nowrap text-right tabular-nums",
          big && "self-center text-xl tracking-tight text-primary"
        )}
      >
        {signedCents(line.amountCents)}
      </span>
      {reserve ? <span className="-mt-1.5 flex justify-end">{action}</span> : null}
    </li>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col border-t border-glass-border pt-4 first:border-t-0 first:pt-0">
      <div className="flex min-h-8 items-center justify-between gap-2 pb-1">
        <h3 className="text-[13px] font-semibold text-foreground/85">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function MoneyCard({ trip }: { trip: TripPageVM }) {
  const open = useTripDialogs();
  const { priceOpen, openPrice } = useTripEditing();
  const [expanded, setExpanded] = useState(false);
  const rights = pageRights(trip);
  const v = trip.viewer;
  const lines = trip.card.guest.filter((l) => l.kind !== "LEFT");
  const left = trip.card.guest.find((l) => l.kind === "LEFT") ?? null;
  const priced = trip.lines.length > 0;
  const summary = left
    ? `${left.label} ${signedCents(left.amountCents)}${left.detail ? ` · ${left.detail}` : ""}`
    : "Not priced yet";
  const canRecord = v.canRecordPayments && trip.stage !== "LOST";
  const quoting = trip.stage === "REQUESTED" || trip.stage === "QUOTED";
  const balanceDue = BOOKED_STAGES.includes(trip.stage) && trip.money.balanceCents > 0;
  // The rows' action column (a payment's ⋯, the pencils) only for viewers who get any:
  // a broker's card has none, so its amounts reach the panel's edge.
  const reserve = v.canRefund || v.canSeeEconomics;

  return (
    <GlassPanel
      title="Money"
      aside={
        canRecord ? (
          // Always glass: the page's one gold button is the header's next step (UI-GUIDE, Buttons).
          <Button
            size="pill-sm"
            variant="glass"
            className="shrink-0"
            onClick={() => open({ kind: "record-payment" })}
          >
            <Plus />
            Record payment
          </Button>
        ) : null
      }
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        className="flex items-center justify-between gap-3 rounded-2xl bg-glass-inset px-4 py-3 text-left text-sm font-medium xl:hidden"
      >
        <span className="min-w-0 tabular-nums">{summary}</span>
        <ChevronDown
          className={cn("size-4 shrink-0 transition-transform", expanded && "rotate-180")}
        />
      </button>

      {/* What to know about the guest's code: never folded away. */}
      {trip.offer?.warnings.map((words) => (
        <p
          key={words}
          className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-xs font-medium text-warning"
        >
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
          {words}
        </p>
      ))}

      <div className={cn("flex-col gap-4", expanded ? "flex" : "hidden", "xl:flex")}>
        <Section
          title="Guest pays"
          action={
            rights.canPrice && priced && !priceOpen ? (
              <MiniButton label="Edit the price" onClick={() => openPrice()}>
                <Pencil className="size-3.5" />
              </MiniButton>
            ) : null
          }
        >
          {!priced ? (
            <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm text-muted-foreground">
              Not priced yet.
              {rights.canPrice && !priceOpen ? (
                <Button type="button" variant="glass" size="pill-sm" onClick={() => openPrice()}>
                  Price it
                </Button>
              ) : null}
            </div>
          ) : null}
          {!priced && trip.offer ? (
            <p className="pb-2 text-sm">{codeWaitsWords(trip.offer.terms)}</p>
          ) : null}
          <ul className="flex flex-col">
            {lines.map((l) => (
              <Row
                key={l.key}
                line={l}
                reserve={reserve}
                action={l.paymentId ? <PaymentMenu trip={trip} paymentId={l.paymentId} /> : null}
                // Not money yet: greyed, so it doesn't read as received.
                className={l.kind === "CLEARING" ? "text-muted-foreground" : undefined}
              />
            ))}
            <ToReview trip={trip} reserve={reserve} />
          </ul>
          {left && priced ? <DueBox line={left} /> : null}
          <MoneyNotes trip={trip} />
        </Section>

        {priced && trip.card.whereItGoes.length > 0 ? <WhereItGoes trip={trip} /> : null}
        {/* The broker it's assigned to sees one line in place of Where it goes (8.3). */}
        {priced && trip.card.forBroker ? (
          <ul className="border-t border-glass-border pt-3">
            <Row line={trip.card.forBroker} reserve={reserve} />
          </ul>
        ) : null}

        {/* Only with something to send: the guest's link is copied from the header's ⋯.
            Nothing is sent while a bank payment is clearing: the guest can pay nothing online
            until it lands, and the send (a quote or the pay link) would be refused. */}
        {rights.canSend && trip.money.clearingCents === 0 && (quoting || balanceDue) ? (
          <SendToGuest trip={trip} />
        ) : null}
      </div>
    </GlassPanel>
  );
}

/**
 * The guest section's last line, in the tinted box (9.3: "Balance due · Sat Oct 31  $1,669.04").
 * Gold while there's money to collect or give back; plain for what was kept
 * and for a balance a bank payment is clearing for.
 */
function DueBox({ line }: { line: MoneyCardLine }) {
  const owing = line.amountCents > 0 && line.label !== "Kept" && line.moves?.what !== "CLEARING";
  return (
    <div
      className={cn(
        "mt-2.5 flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5",
        owing ? "bg-primary-soft" : "bg-glass-inset"
      )}
    >
      <span className="min-w-0 text-sm">
        <span className="font-semibold">{line.label}</span>
        {line.detail ? <span className="text-muted-foreground"> · {line.detail}</span> : null}
      </span>
      <span className={cn("shrink-0 text-lg font-semibold tabular-nums", owing && "text-primary")}>
        {signedCents(line.amountCents)}
      </span>
    </div>
  );
}

/** A payment's ⋯: Refund, Correct (money recorded by mistake), and the payment in Stripe. */
function PaymentMenu({ trip, paymentId }: { trip: TripPageVM; paymentId: string }) {
  const open = useTripDialogs();
  const p = trip.payments.find((x) => x.id === paymentId);
  if (!p) return null;
  const manual =
    p.method !== null && (MANUAL_PAYMENT_METHODS as readonly string[]).includes(p.method);
  const canRefund = trip.viewer.canRefund && p.state === "SUCCEEDED" && p.refundableCents > 0;
  const canCorrect =
    trip.viewer.canCorrectPayments && p.state === "SUCCEEDED" && manual && p.refunds.length === 0;
  if (!canRefund && !canCorrect && !p.stripeUrl) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Payment actions"
          className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground data-[state=open]:bg-glass-strong"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {canRefund ? (
          <DropdownMenuItem onSelect={() => open({ kind: "refund", paymentId: p.id })}>
            Refund
          </DropdownMenuItem>
        ) : null}
        {canCorrect ? (
          <DropdownMenuItem onSelect={() => open({ kind: "correct", paymentId: p.id })}>
            Correct
          </DropdownMenuItem>
        ) : null}
        {p.stripeUrl ? (
          <DropdownMenuItem asChild>
            <a href={p.stripeUrl} target="_blank" rel="noreferrer">
              Open in Stripe
              <ExternalLink className="ml-auto size-3.5" />
            </a>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A deadline staff act on, on the team's clock: "Fri, Nov 6, 2:00 PM", and "2:00 PM EST" when the
 * boat is on another one, where the hour could be taken for the boat's.
 */
function deadlineWords(at: Date, trip: TripPageVM, now: Date): string {
  return `${dayWords(at, TEAM_TIMEZONE, now)}, ${teamTime(at, "h:mm a", trip.timezone)}`;
}

/** What the guest section can't say in a line: refunds made in Stripe to decide, and open disputes. */
function ToReview({ trip, reserve }: { trip: TripPageVM; reserve: boolean }) {
  const open = useTripDialogs();
  const review = trip.payments.flatMap((p) => p.refunds.filter((r) => r.needsReview));
  const disputes = trip.payments.flatMap((p) =>
    p.disputes.filter((d) => d.status === "OPEN").map((d) => ({ ...d, stripeUrl: p.stripeUrl }))
  );
  return (
    <>
      {review.map((r) => (
        <Row
          key={`review-${r.id}`}
          reserve={reserve}
          line={{
            label: "Refund made in Stripe",
            amountCents: r.amountCents,
            detail: "Does it lower the price?",
            strong: false,
          }}
          action={
            trip.viewer.canRefund ? (
              <MiniButton
                label="Decide this refund"
                onClick={() => open({ kind: "classify", refundId: r.id })}
              >
                <Pencil className="size-3.5" />
              </MiniButton>
            ) : null
          }
        />
      ))}
      {disputes.map((d) => (
        <Row
          key={`dispute-${d.id}`}
          reserve={reserve}
          className="text-destructive"
          line={{
            label: "Disputed by the guest",
            amountCents: d.amountCents,
            detail:
              [
                d.reason ? d.reason.replaceAll("_", " ") : null,
                d.evidenceDueAt
                  ? `answer by ${deadlineWords(d.evidenceDueAt, trip, new Date())}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ") || null,
            strong: false,
          }}
          action={
            d.stripeUrl ? (
              <a
                href={d.stripeUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="The dispute in Stripe"
                className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
              >
                <ExternalLink className="size-3.5" />
              </a>
            ) : null
          }
        />
      ))}
    </>
  );
}

/** Why it pays later, the hold on the dates, and the deposit and due date: under the guest's lines. */
function MoneyNotes({ trip }: { trip: TripPageVM }) {
  const open = useTripDialogs();
  const rights = pageRights(trip);
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const schedule = isAdmin && rights.editOpen && trip.lines.length > 0;
  // A booked trip's own hold goes without saying; a quote's, a checkout's or a clearing payment's doesn't.
  const hold = trip.hold !== null && trip.hold.kind !== "TRIP";
  if (!trip.payLaterReason && !hold && !schedule) return null;
  return (
    <div className="mt-3 flex flex-col gap-2 text-xs text-muted-foreground">
      {trip.payLaterReason ? <p>Pays later: {trip.payLaterReason}</p> : null}
      {hold ? <HoldLine trip={trip} /> : null}
      {schedule ? (
        <button
          type="button"
          className="self-start font-medium text-primary-strong hover:underline"
          onClick={() => open({ kind: "schedule" })}
        >
          Change the deposit or due date
        </button>
      ) : null}
    </div>
  );
}

const HOLD_CHOICES = [24, 48, 72, 168];

/** "24 hours", "3 days": a hold length as the pills say it (the composer's words). */
const holdWords = (h: number) => (h < 48 ? `${h} hours` : `${h / 24} days`);

/** Hold lengths as pills that scroll in their own track on a phone, not the page. */
function HoldPills({
  label,
  choices,
  value,
  onChange,
}: {
  label: string;
  choices: number[];
  value: string;
  onChange: (hours: string) => void;
}) {
  return (
    <SegmentedPills
      label={label}
      size="sm"
      options={choices.map((h) => ({ value: String(h), label: holdWords(h) }))}
      value={value}
      onChange={onChange}
      // Beside Extend, the track gives way and scrolls rather than pushing the button out.
      className="min-w-0 shrink"
    />
  );
}

function HoldLine({ trip }: { trip: TripPageVM }) {
  const run = useTripRunner();
  const rights = pageRights(trip);
  const [hours, setHours] = useState("24");
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => new Date());
  const hold = trip.hold!;
  const expired = hold.expiresAt !== null && hold.expiresAt.getTime() <= now.getTime();
  const canExtend =
    rights.canSend &&
    trip.stage === "QUOTED" &&
    (hold.kind === "QUOTE_HOLD" || hold.kind === "CHECKOUT_HOLD");

  async function extend() {
    setBusy(true);
    await run(() => extendQuoteHoldAction({ tripId: trip.tripId, hours: Number(hours) }));
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-2">
      <span>
        <span className="font-medium text-foreground">{BUSY_KIND_LABELS[hold.kind]}</span>
        {hold.expiresAt
          ? `${expired ? " ran out " : " until "}${deadlineWords(hold.expiresAt, trip, now)}`
          : " · the dates are held"}
      </span>
      {canExtend ? (
        <div className="flex min-w-0 items-center gap-2">
          <HoldPills
            label="Extend the hold by"
            choices={HOLD_CHOICES}
            value={hours}
            onChange={setHours}
          />
          <Button
            variant="glass"
            size="pill-sm"
            className="shrink-0"
            onClick={() => void extend()}
            disabled={busy}
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : "Extend"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Where it goes (admins): owner gets, captain and costs, KOS keeps, commission, Stripe fees, KOS net. */
function WhereItGoes({ trip }: { trip: TripPageVM }) {
  const open = useTripDialogs();
  const v = trip.viewer;
  // Where it goes starts from what the guest pays: when that's the Total just above, it isn't said twice.
  const total = trip.card.guest.find((l) => l.kind === "TOTAL")?.amountCents;
  const lines = trip.card.whereItGoes.filter(
    (l) => !(l.kind === "GUEST_PAYS" && !l.detail && l.amountCents === total)
  );
  const hasCosts = lines.some((l) => l.kind === "COSTS");
  const canCost = v.canSeeEconomics && v.canEdit;

  const actionFor = (l: MoneyCardLine): ReactNode => {
    if (l.kind === "OWNER" && l.tripBoatId && v.canSetOwnerPay) {
      const boat = trip.boats.find((b) => b.tripBoatId === l.tripBoatId);
      if (!boat || boat.ownerIsHouse) return null;
      return (
        <MiniButton
          label="Edit what the owner gets"
          onClick={() => open({ kind: "owner-pay", tripBoatId: boat.tripBoatId })}
        >
          <Pencil className="size-3.5" />
        </MiniButton>
      );
    }
    if (l.kind === "COSTS" && canCost) {
      return (
        <MiniButton label="Edit the captain and costs" onClick={() => open({ kind: "costs" })}>
          <Pencil className="size-3.5" />
        </MiniButton>
      );
    }
    return null;
  };

  return (
    <Section title="Where it goes">
      <ul className="flex flex-col">
        {lines.map((l) => (
          <Fragment key={l.key}>
            <Row line={l} action={actionFor(l)} big={l.kind === "KOS_NET"} />
            {l.kind === "KOS_KEEPS" && trip.card.lowMargin ? (
              <li className="my-1 flex items-center gap-2 rounded-xl bg-warning-soft px-3 py-2 text-xs font-medium text-warning">
                <AlertTriangle className="size-3.5 shrink-0" />
                {LOW_MARGIN_WORDS}
              </li>
            ) : null}
          </Fragment>
        ))}
      </ul>
      {!hasCosts && canCost && trip.stage !== "LOST" ? (
        <button
          type="button"
          className="mt-1 self-start text-xs font-medium text-primary-strong hover:underline"
          onClick={() => open({ kind: "costs" })}
        >
          Add a captain cost or a trip cost
        </button>
      ) : null}
    </Section>
  );
}

/** "Email Aidan the pay link now": by the ways the guest can be reached ("Send" for both, or neither). */
function payLinkTitle(first: string, canEmail: boolean, canText: boolean): string {
  const verb = canEmail === canText ? "Send" : canText ? "Text" : "Email";
  return `${verb} ${first} the pay link now`;
}

/** "Email the link", "Text the link" or both: what pressing it sends. */
function payLinkButton(email: boolean, sms: boolean): string {
  if (email && sms) return "Email and text the link";
  return sms ? "Text the link" : "Email the link";
}

/**
 * Why the pay link is optional on a booked trip: the reminders go on their
 * own (balance-reminders: by email, before the due date and on the day,
 * not on pay later). Once it's overdue no more go, so it says that instead.
 * A balance a bank payment is clearing for never gets here: there's no link
 * to send.
 */
function payLinkNote(trip: TripPageVM, first: string, now: Date): string | null {
  const due = trip.money.dueDate;
  if (trip.payLaterReason !== null)
    return "Optional: this trip pays later, so no reminders go out.";
  if (!due) return null;
  const day = localDayWords(due, now);
  if (trip.money.overdue) return `It was due ${day}. No more reminders go out on their own.`;
  if (!trip.customer.email) return "No email on file, so no reminders go out.";
  return `Optional: we email ${first} a reminder before the due date and again on the day (${day}).`;
}

/**
 * Send to the guest. Requested and Quoted: the quote, by email and, with
 * their consent, text, with how long it holds the date; the button is the
 * header's own words (Send the quote, Send the quote again), so the two
 * read as the same send. Booked with a balance: the pay link now, said to
 * be optional, since the reminders go on their own. Their trip page's link
 * is copied from the header's ⋯.
 */
function SendToGuest({ trip }: { trip: TripPageVM }) {
  const run = useTripRunner();
  const quoting = trip.stage === "REQUESTED" || trip.stage === "QUOTED";
  const balance = BOOKED_STAGES.includes(trip.stage) && trip.money.balanceCents > 0;
  const canEmail = Boolean(trip.customer.email);
  const canText = Boolean(trip.customer.phone) && trip.customer.smsConsent;
  const [email, setEmail] = useState(canEmail);
  const [sms, setSms] = useState(canText);
  const [holdHours, setHoldHours] = useState(String(trip.terms.quoteHoldHours));
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => new Date());
  const first = trip.customer.name.trim().split(/\s+/)[0] || "the guest";
  const priced = trip.money.totalCents > 0 && activeBoats(trip).length > 0;
  const note = quoting ? null : payLinkNote(trip, first, now);

  async function send() {
    setBusy(true);
    if (quoting) {
      await run((ack) =>
        sendQuoteAction({
          tripId: trip.tripId,
          email,
          sms: sms && canText,
          holdHours: Number(holdHours),
          acknowledgeWarnings: ack,
        })
      );
    } else {
      await run(() => sendBalanceLinkAction({ tripId: trip.tripId, email, sms: sms && canText }));
    }
    setBusy(false);
  }

  const canSend = (quoting && priced) || balance;
  const sendEmail = email && canEmail;
  const sendSms = sms && canText;
  return (
    <section className="flex flex-col gap-3 border-t border-glass-border pt-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-[13px] font-semibold text-foreground/85">
          {quoting ? `Send to ${first}` : payLinkTitle(first, canEmail, canText)}
        </h3>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </div>
      {canSend ? (
        <div className="flex flex-col gap-4">
          <Field
            label="By"
            hint={
              canText
                ? undefined
                : trip.customer.phone
                  ? "They haven't agreed to texts."
                  : "No phone on file."
            }
          >
            <div role="group" aria-label={`Send to ${first} by`} className="flex flex-wrap gap-2">
              <TogglePill on={sendEmail} disabled={!canEmail} onClick={() => setEmail((e) => !e)}>
                Email
              </TogglePill>
              <TogglePill on={sendSms} disabled={!canText} onClick={() => setSms((t) => !t)}>
                Text
              </TogglePill>
            </div>
          </Field>
          {quoting ? (
            <Field label="Hold the date for">
              <HoldPills
                label="Hold the date for"
                choices={[...new Set([trip.terms.quoteHoldHours, ...HOLD_CHOICES])].sort(
                  (a, b) => a - b
                )}
                value={holdHours}
                onChange={setHoldHours}
              />
            </Field>
          ) : null}
        </div>
      ) : quoting ? (
        <p className="text-xs text-muted-foreground">Price the trip before sending it.</p>
      ) : null}
      {canSend ? (
        <Button
          variant="glass"
          size="pill"
          onClick={() => void send()}
          disabled={busy || (!sendEmail && !sendSms)}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Send />}
          {quoting
            ? trip.stage === "REQUESTED"
              ? "Send the quote"
              : "Send the quote again"
            : payLinkButton(sendEmail, sendSms)}
        </Button>
      ) : null}
    </section>
  );
}
