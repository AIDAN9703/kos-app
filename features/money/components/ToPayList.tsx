import Link from "next/link";
import { Banknote, CalendarClock, Landmark } from "lucide-react";
import { AdminEmptyState } from "@/shared/admin/components/AdminEmptyState";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import {
  PAYOUT_METHOD_LABELS,
  zelleLabel,
} from "@/features/owner-accounts/owner-accounts.constants";
import { MarkSentButton } from "@/features/owner-payouts/components/MarkSentButton";
import type {
  AutoRow,
  DecisionRow,
  PayGroupKey,
  ProblemRow,
  RefundRow,
  StripeShortRow,
  ToPay,
  ZelleRow,
} from "../money.types";
import { dayLabel, DotTitle, money, MoneyChip, MoneyGroup, MoneyRow, RowLink } from "./MoneyRow";
import { UseSuggestedPayButton } from "./UseSuggestedPayButton";

const GROUPS: Record<PayGroupKey, { title: string; tone: "warn" | "ok" | "info" | "bad" }> = {
  ZELLE: { title: "Send by Zelle", tone: "warn" },
  AUTO: { title: "Going automatically", tone: "ok" },
  DECISION: { title: "Waiting on a decision", tone: "info" },
  PROBLEMS: { title: "Problems", tone: "bad" },
};

const WHY: Record<DecisionRow["why"], string> = {
  CANCELLED: "cancelled",
  DROPPED: "boat dropped",
  REFUNDED: "refunded before the trip",
};

/** KOS's balance in the Stripe Dashboard: where staff add money before a run. */
const STRIPE_BALANCE_URL = "https://dashboard.stripe.com/balance/overview";

/** The owner face (PORTALS 3.4: owner records live under People). */
const ownerHref = (id: string) => `/admin/people/owners/${id}`;
const tripHref = (id: string) => `/admin/trips/${id}`;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function TripLine({
  row,
  children,
}: {
  row: { tripId: string; tripRef: string; boatName: string };
  children?: string;
}) {
  return (
    <>
      <RowLink href={tripHref(row.tripId)}>{row.tripRef}</RowLink> · {row.boatName}
      {children ? ` · ${children}` : null}
    </>
  );
}

function DueChip({ row }: { row: ZelleRow }) {
  if (row.daysLate > 0) return <MoneyChip tone="bad">{plural(row.daysLate, "day")} late</MoneyChip>;
  if (row.daysLate === 0) return <MoneyChip tone="warn">Due today</MoneyChip>;
  if (row.daysLate === -1) return <MoneyChip tone="neutral">Due tomorrow</MoneyChip>;
  return <MoneyChip tone="neutral">Due {dayLabel(row.dueOn)}</MoneyChip>;
}

function Zelle({ row }: { row: ZelleRow }) {
  return (
    <MoneyRow
      href={ownerHref(row.ownerAccountId)}
      title={row.ownerName}
      sub={<TripLine row={row}>{`ended ${dayLabel(row.endedOn)}`}</TripLine>}
      meta={
        <>
          <DueChip row={row} />
          {row.zelleContact ? (
            <span className="inline-flex min-w-0 items-center gap-1 text-foreground/85">
              Zelle
              <CopyableText
                value={zelleLabel(row.zelleContact)}
                label="Zelle"
                className="text-[13px] tabular-nums text-foreground/85"
              />
            </span>
          ) : (
            <span>No Zelle on file</span>
          )}
        </>
      }
      amountCents={row.amountCents}
      action={
        <MarkSentButton
          target={{
            ownerAccountId: row.ownerAccountId,
            ownerName: row.ownerName,
            tripBoatId: row.tripBoatId,
            tripLabel: `${row.tripRef} · ${row.boatName}, ended ${dayLabel(row.endedOn, "EEE, MMM d")}`,
            zelleContact: row.zelleContact,
            amountCents: row.amountCents,
          }}
        />
      }
    />
  );
}

/** A guest's refund paid back by hand: send it, then Mark sent. */
function GuestRefund({ row }: { row: RefundRow }) {
  return (
    <MoneyRow
      href={tripHref(row.tripId)}
      title={row.guestName}
      sub={
        <>
          <RowLink href={tripHref(row.tripId)}>{row.tripRef}</RowLink> · refund
        </>
      }
      meta={
        <>
          {row.daysWaiting > 0 ? (
            <MoneyChip tone={row.daysWaiting > 2 ? "bad" : "warn"}>
              Waiting {plural(row.daysWaiting, "day")}
            </MoneyChip>
          ) : (
            <MoneyChip tone="warn">Due today</MoneyChip>
          )}
          <span>Back by {row.method}</span>
        </>
      }
      amountCents={row.amountCents}
      action={
        <MarkSentButton
          target={{
            kind: "refund",
            refundId: row.refundId,
            guestName: row.guestName,
            tripLabel: `${row.tripRef}, refund promised ${dayLabel(row.sinceOn, "EEE, MMM d")}`,
            method: row.method,
            amountCents: row.amountCents,
          }}
        />
      }
    />
  );
}

function Auto({ row }: { row: AutoRow }) {
  return (
    <MoneyRow
      href={ownerHref(row.ownerAccountId)}
      title={row.ownerName}
      sub={<TripLine row={row}>{dayLabel(row.tripOn)}</TripLine>}
      meta={
        <span className="inline-flex items-center gap-2">
          <Landmark className="size-4 shrink-0" aria-hidden />
          Direct deposit
          {row.bankLast4 ? (
            <span className="tabular-nums text-foreground/85">•••{row.bankLast4}</span>
          ) : null}
        </span>
      }
      amountCents={row.amountCents}
      action={
        <span className="inline-flex items-center gap-2">
          <CalendarClock className="size-4 shrink-0" aria-hidden />
          {row.sending ? "On its way to their bank" : `Releases ${dayLabel(row.releasesOn)}`}
        </span>
      }
    />
  );
}

function Decision({ row }: { row: DecisionRow }) {
  return (
    <MoneyRow
      href={ownerHref(row.ownerAccountId)}
      title={row.ownerName}
      sub={<TripLine row={row}>{`${dayLabel(row.tripOn)} · ${WHY[row.why]}`}</TripLine>}
      meta={
        <span>{row.suggestedCents !== null ? "Suggested owner pay" : "Owner pay to decide"}</span>
      }
      amountCents={row.suggestedCents}
      action={
        row.suggestedCents !== null ? (
          <>
            <Button asChild variant="glass" className="h-10 border-0 px-5 font-semibold">
              <Link href={tripHref(row.tripId)}>Set</Link>
            </Button>
            <UseSuggestedPayButton
              tripId={row.tripId}
              tripBoatId={row.tripBoatId}
              cents={row.suggestedCents}
            />
          </>
        ) : (
          <Button asChild className="h-10 rounded-full px-5 font-semibold">
            <Link href={tripHref(row.tripId)}>Set owner pay</Link>
          </Button>
        )
      }
    />
  );
}

/** KOS's Stripe balance can't cover the next run's direct deposits (PORTALS 9.9). */
function StripeShort({ row }: { row: StripeShortRow }) {
  return (
    <MoneyRow
      href={STRIPE_BALANCE_URL}
      external
      title={`Stripe balance is ${money(row.shortCents)} short for ${dayLabel(row.runOn, "EEEE")}'s direct deposits`}
      sub={`${money(row.dueCents)} due ${dayLabel(row.runOn)} · ${money(row.availableCents)} available`}
      action={
        <Button asChild className="h-10 rounded-full px-5 font-semibold">
          <a href={STRIPE_BALANCE_URL} target="_blank" rel="noopener noreferrer">
            Open Stripe
          </a>
        </Button>
      }
    />
  );
}

function Problem({ row }: { row: ProblemRow }) {
  const method = PAYOUT_METHOD_LABELS[row.method].toLowerCase();
  return (
    <MoneyRow
      href={ownerHref(row.ownerAccountId)}
      title={`Payout to ${row.ownerName} failed`}
      sub={
        <>
          <TripLine row={row} /> · {method}
          {row.bankLast4 && row.method === "STRIPE" ? (
            <span className="tabular-nums"> •••{row.bankLast4}</span>
          ) : null}{" "}
          · sent {dayLabel(row.sentOn, "MMM d")}
        </>
      }
      meta={
        row.failureReason ? (
          <span className="line-clamp-2 text-destructive" title={row.failureReason}>
            {row.failureReason}
          </span>
        ) : undefined
      }
      amountCents={row.amountCents}
      action={
        <Button asChild className="h-10 rounded-full px-5 font-semibold">
          <Link href={ownerHref(row.ownerAccountId)}>Open owner</Link>
        </Button>
      }
    />
  );
}

/**
 * To pay: money someone has to send or look at (PORTALS 9.9, 8.7). Send by
 * Zelle has Mark sent, for owners and for guests' refunds paid back by hand;
 * direct deposit goes out on its own and only says when; a decision takes
 * the suggested pay in place (Use $480) or opens the trip (Set); problems
 * open Stripe (the balance is short) or the owner (a failed payout).
 */
export function ToPayList({ data }: { data: ToPay }) {
  if (data.groups.length === 0) {
    return (
      <AdminEmptyState
        icon={Banknote}
        title="Nothing to send by Zelle today"
        description="Direct deposits run each morning on their own."
      />
    );
  }
  const hasZelle = data.groups.some((g) => g.key === "ZELLE");
  return (
    <>
      {hasZelle ? null : (
        <GlassPanel title={<DotTitle tone="neutral">{GROUPS.ZELLE.title}</DotTitle>}>
          <p className="text-sm text-muted-foreground">
            Nothing to send today. Direct deposits run each morning on their own.
          </p>
        </GlassPanel>
      )}
      {data.groups.map((group) => (
        <MoneyGroup key={group.key} title={GROUPS[group.key].title} tone={GROUPS[group.key].tone}>
          {group.rows.map((row) => {
            switch (row.kind) {
              case "ZELLE":
                return <Zelle key={row.key} row={row} />;
              case "REFUND":
                return <GuestRefund key={row.key} row={row} />;
              case "AUTO":
                return <Auto key={row.key} row={row} />;
              case "DECISION":
                return <Decision key={row.key} row={row} />;
              case "FAILED":
                return <Problem key={row.key} row={row} />;
              case "STRIPE_SHORT":
                return <StripeShort key={row.key} row={row} />;
            }
          })}
        </MoneyGroup>
      ))}
    </>
  );
}
