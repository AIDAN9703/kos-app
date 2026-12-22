import Link from "next/link";
import { CalendarClock, Landmark } from "lucide-react";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { Button } from "@/shared/components/ui/button";
import { zelleLabel } from "@/features/owner-accounts/owner-accounts.constants";
import { MarkSentButton } from "@/features/owner-payouts/components/MarkSentButton";
import { ReleasePayButton } from "@/features/owner-payouts/components/ReleasePayButton";
import type {
  AutoRow,
  DecisionRow,
  PayGroupKey,
  ProblemRow,
  RefundRow,
  ReleaseRow,
  StripeShortRow,
  ToPayVM,
  ZelleRow,
} from "../money.types";
import { dayLabel, MoneyChip, MoneyGroup, MoneyRow, RowLink } from "./MoneyRow";
import { UseSuggestedPayButton } from "./UseSuggestedPayButton";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents } from "@/shared/money/cents";
import { payoutMethodWords } from "@/shared/money/method-words";

const GROUPS: Record<PayGroupKey, { title: string; tone: "warn" | "ok" | "info" | "bad" }> = {
  ZELLE: { title: "Send by Zelle", tone: "warn" },
  RELEASE: { title: "To release", tone: "warn" },
  AUTO: { title: "Released", tone: "ok" },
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

/** The owner face (PORTALS 3.4: owner records live in the Directory). */
const ownerHref = (id: string) => `/admin/directory/owners/${id}`;
const tripHref = (id: string) => `/admin/trips/${id}`;

/** In place of Mark sent for someone who can't send it. */
const SUPER_ADMIN_SENDS = "A super admin sends it";
/** In place of Release for someone who can't release it. */
const SUPER_ADMIN_RELEASES = "A super admin releases it";

/** In place of Mark sent or Release while a new Zelle or bank waits (B39): the owner face has Approve. */
function ApproveFirst({ ownerAccountId, what }: { ownerAccountId: string; what: string }) {
  return (
    <Button asChild size="pill">
      <Link href={ownerHref(ownerAccountId)}>Approve their {what}</Link>
    </Button>
  );
}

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

function Zelle({ row, canSend }: { row: ZelleRow; canSend: boolean }) {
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
        !canSend ? (
          SUPER_ADMIN_SENDS
        ) : row.zelleContact && !row.approved ? (
          <ApproveFirst ownerAccountId={row.ownerAccountId} what="Zelle" />
        ) : (
          <MarkSentButton
            target={{
              ownerAccountId: row.ownerAccountId,
              ownerName: row.ownerName,
              tripBoatId: row.tripBoatId,
              tripLabel: `${row.tripRef} · ${row.boatName}, ended ${dayLabel(row.endedOn)}`,
              zelleContact: row.zelleContact,
              amountCents: row.amountCents,
            }}
          />
        )
      }
    />
  );
}

/** Direct deposit for a trip that's over: a super admin releases it (B37), to an approved bank. */
function Release({ row, canRelease }: { row: ReleaseRow; canRelease: boolean }) {
  return (
    <MoneyRow
      href={ownerHref(row.ownerAccountId)}
      title={row.ownerName}
      sub={<TripLine row={row}>{`ended ${dayLabel(row.endedOn)}`}</TripLine>}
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
        !canRelease ? (
          SUPER_ADMIN_RELEASES
        ) : row.approved ? (
          <ReleasePayButton
            target={{
              tripBoatId: row.tripBoatId,
              ownerName: row.ownerName,
              tripLabel: `${row.tripRef} · ${row.boatName}, ended ${dayLabel(row.endedOn)}`,
              amountCents: row.amountCents,
              bankLast4: row.bankLast4,
            }}
          />
        ) : (
          <ApproveFirst ownerAccountId={row.ownerAccountId} what="bank" />
        )
      }
    />
  );
}

/** A guest's refund paid back by hand: send it, then Mark sent. */
function GuestRefund({ row, canSend }: { row: RefundRow; canSend: boolean }) {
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
        canSend ? (
          <MarkSentButton
            target={{
              kind: "refund",
              refundId: row.refundId,
              guestName: row.guestName,
              tripLabel: `${row.tripRef}, refund promised ${dayLabel(row.sinceOn)}`,
              method: row.method,
              amountCents: row.amountCents,
            }}
          />
        ) : (
          SUPER_ADMIN_SENDS
        )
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
            <Button asChild variant="glass" size="pill">
              <Link href={tripHref(row.tripId)}>Set</Link>
            </Button>
            <UseSuggestedPayButton
              tripId={row.tripId}
              tripBoatId={row.tripBoatId}
              cents={row.suggestedCents}
            />
          </>
        ) : (
          <Button asChild size="pill">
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
      title={`Stripe balance is ${formatCents(row.shortCents)} short for ${dayLabel(row.runOn, "EEEE")}'s direct deposits`}
      sub={`${formatCents(row.dueCents)} due ${dayLabel(row.runOn)} · ${formatCents(row.availableCents)} available`}
      action={
        <Button asChild size="pill">
          <a href={STRIPE_BALANCE_URL} target="_blank" rel="noopener noreferrer">
            Open Stripe
          </a>
        </Button>
      }
    />
  );
}

function Problem({ row }: { row: ProblemRow }) {
  const method = payoutMethodWords(row.method);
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
          · sent {dayLabel(row.sentOn)}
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
        <Button asChild size="pill">
          <Link href={ownerHref(row.ownerAccountId)}>Open owner</Link>
        </Button>
      }
    />
  );
}

/**
 * To pay: money someone has to send or look at (PORTALS 9.9, 8.7). Send by
 * Zelle has Mark sent, for owners and for guests' refunds paid back by hand
 * (a super admin's; anyone else reads who sends it); direct deposit for a
 * trip that's over waits in To release for a super admin's Release, and
 * once released says when it goes out. A new Zelle or bank is approved on
 * the owner face first (Approve their Zelle, B39); a decision takes
 * the suggested pay in place (Use $480) or opens the trip (Set); problems
 * open Stripe (the balance is short) or the owner (a failed payout). Each
 * row has at most one gold button, its next step. Only the groups with rows
 * show: no Send by Zelle panel means nothing to send by hand.
 */
export function ToPayList({ data }: { data: ToPayVM }) {
  if (data.groups.length === 0) {
    return (
      <EmptyState title="Nothing to pay">
        Nothing to send by Zelle and no direct deposits to release. Released direct deposits go out
        on the next morning&apos;s run.
      </EmptyState>
    );
  }
  return (
    <>
      {data.groups.map((group) => (
        <MoneyGroup key={group.key} title={GROUPS[group.key].title} tone={GROUPS[group.key].tone}>
          {group.rows.map((row) => {
            switch (row.kind) {
              case "ZELLE":
                return <Zelle key={row.key} row={row} canSend={data.canPayOwners} />;
              case "REFUND":
                return <GuestRefund key={row.key} row={row} canSend={data.canRefund} />;
              case "RELEASE":
                return <Release key={row.key} row={row} canRelease={data.canPayOwners} />;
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
