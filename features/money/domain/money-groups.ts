import {
  lastLocalDay,
  nextPayoutRun,
  payoutDay,
  payoutRunAt,
} from "@/features/owner-payouts/domain/payout-date";
import { bankPartCents, toReleaseCents } from "@/features/owner-payouts/domain/release";
import { zelleToSendCents } from "@/features/owner-payouts/domain/zelle";
import {
  diffDays,
  localDate,
  TEAM_TIMEZONE,
  teamToday,
  type LocalDate,
} from "@/shared/domain/local-time";
import type { PayoutMethod } from "@/shared/domain/values";
import { balanceIsClearing, type PayoutHold } from "@/shared/money";
import type {
  AutoRow,
  CollectGroup,
  CollectGroupKey,
  CollectRow,
  DecisionRow,
  PayGroup,
  PayRow,
  ProblemRow,
  RefundRow,
  ReleaseRow,
  StripeShortRow,
  ToCollect,
  ToPay,
  ZelleRow,
} from "../money.types";

/**
 * Money's lists (PORTALS 9.9), worked out from the reads that exist today:
 * what guests still owe (finance.reads' balancesOwed) and where each owner's
 * pay stands (owner-payouts' payout lines and failed payouts). Pure: the door
 * loads the facts, this sorts them into the screen's groups by urgency.
 */

/** "Due this week": due within the next 7 days, today included. */
const DUE_SOON_DAYS = 7;

const sum = (cents: number[]) => cents.reduce((total, c) => total + c, 0);

// ── To collect ──────────────────────────────────────────────────────────────

/** A booked trip that still owes money (finance.reads' balancesOwed). */
export interface BalanceFact {
  tripId: string;
  tripRef: string;
  customerName: string;
  balanceCents: number;
  /** Bank payments on their way in. */
  clearingCents: number;
  dueDate: LocalDate | null;
  /** Worked out in the trip's own zone, as `timezone` here. */
  overdue: boolean;
  timezone: string;
  /** How the guest can be sent the balance link (an email, or texts they agreed to). */
  contact?: { email: boolean; sms: boolean } | null;
}

const COLLECT_ORDER: CollectGroupKey[] = ["OVERDUE", "THIS_WEEK", "LATER", "CLEARING"];

function collectGroupOf(row: CollectRow): CollectGroupKey {
  if (row.clearing) return "CLEARING";
  if (row.overdue) return "OVERDUE";
  if (row.days !== null && row.days < DUE_SOON_DAYS) return "THIS_WEEK";
  return "LATER";
}

/** Overdue first (most overdue first), then the earliest due date (none last), then the biggest balance. */
function byCollectUrgency(a: CollectRow, b: CollectRow): number {
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  return b.balanceCents - a.balanceCents;
}

/**
 * Guest balances in four groups: Overdue, Due this week, Later (a later due
 * date, or none), and last the ones a bank payment that covers them is
 * clearing for: there's nothing to chase, so no link to send. Each row's days late or to go count from today where the
 * trip is, the same zone its overdue flag was worked out in, so the two
 * never disagree near midnight. The total and the trip count are what is
 * left to collect: the clearing group keeps its own total and is in neither.
 */
export function groupToCollect(balances: readonly BalanceFact[], now: Date): ToCollect {
  const rows: CollectRow[] = balances
    .filter((b) => b.balanceCents > 0)
    .map((b) => {
      const today = localDate(now, b.timezone);
      const days =
        b.dueDate === null
          ? null
          : b.overdue
            ? Math.max(0, diffDays(today, b.dueDate))
            : Math.max(0, diffDays(b.dueDate, today));
      const clearing = balanceIsClearing(b);
      return {
        tripId: b.tripId,
        tripRef: b.tripRef,
        guestName: b.customerName,
        balanceCents: b.balanceCents,
        dueDate: b.dueDate,
        overdue: b.overdue,
        days,
        clearing,
        clearingCents: Math.max(0, b.clearingCents),
        // No link while any bank payment is clearing: nothing can be paid online until it lands.
        send:
          b.clearingCents <= 0 && b.contact && (b.contact.email || b.contact.sms)
            ? b.contact
            : null,
      };
    })
    .sort(byCollectUrgency);

  const groups: CollectGroup[] = COLLECT_ORDER.map((key) => {
    const inGroup = rows.filter((r) => collectGroupOf(r) === key);
    return { key, rows: inGroup, totalCents: sum(inGroup.map((r) => r.balanceCents)) };
  }).filter((g) => g.rows.length > 0);

  // A balance its bank payment covers is on its way in: not money still to collect.
  const owed = groups.filter((g) => g.key !== "CLEARING");
  return {
    groups,
    totalCents: sum(owed.map((g) => g.totalCents)),
    trips: new Set(owed.flatMap((g) => g.rows.map((r) => r.tripId))).size,
  };
}

// ── To pay ──────────────────────────────────────────────────────────────────

/** One trip boat's owner pay (owner-payouts' PayoutLine has this shape). */
export interface PayLineFact {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  ownerAccountId: string;
  boatName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  position: {
    unpaidCents: number;
    uncoveredCents: number;
    pendingCents: number;
    heldCents: number;
  };
  hold: PayoutHold | null;
  /** The trip is over and nothing holds it. */
  payable: boolean;
  /** The daily run pays it (direct deposit, set up before the trip ended). */
  autoPaid: boolean;
  /** A super admin released it (B37), while that stands. */
  releasedAt: Date | null;
  /** Where it goes (their bank, else their Zelle) is approved (B39). */
  payeeApproved: boolean;
  /** Their bank is approved (B39), for what's deposited there. */
  bankApproved: boolean;
  isHouse: boolean;
  suggestedAfterCancelCents: number | null;
}

/** How an owner is paid, as the rows show it. */
export interface OwnerPayFact {
  name: string;
  zelleContact: string | null;
  bankLast4: string | null;
}

/** An owner payout that failed, with nothing sent for its trip boat since. */
export interface FailedPayoutFact {
  payoutId: string;
  ownerAccountId: string;
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  boatName: string;
  startsAt: Date;
  timezone: string;
  method: PayoutMethod;
  amountCents: number;
  failureReason: string | null;
  sentAt: Date;
}

/** A guest refund paid back by hand that nobody has marked sent (a PENDING refund with no Stripe id). */
export interface PendingRefundFact {
  refundId: string;
  tripId: string;
  tripRef: string;
  guestName: string;
  /** How it goes back, in words: "Zelle", "cash", "check". */
  method: string;
  amountCents: number;
  createdAt: Date;
}

const DECISION_WHY: Partial<Record<PayoutHold, DecisionRow["why"]>> = {
  CANCELLED_AWAITING_DECISION: "CANCELLED",
  DROPPED_AWAITING_DECISION: "DROPPED",
  REFUNDED_BEFORE_TRIP: "REFUNDED",
};

/** When the daily run releases it: its run, or the next one once that has passed (as autoPayoutDate). */
function releaseRun(endsAt: Date, timezone: string, now: Date): Date {
  const due = payoutRunAt(endsAt, timezone);
  const next = nextPayoutRun(now);
  return due.getTime() >= next.getTime() ? due : next;
}

/**
 * What the next daily run tops up from KOS's own Stripe balance: the part of
 * each direct deposit it releases that isn't already held in the owner's
 * Stripe (uncovered), for the released lines to an approved bank due at that
 * run (or overdue). Pure.
 */
export function nextRunTopUpCents(lines: readonly PayLineFact[], now: Date): number {
  const next = nextPayoutRun(now).getTime();
  return sum(
    lines
      .filter(
        (l) =>
          !l.isHouse &&
          l.autoPaid &&
          l.hold === null &&
          l.releasedAt !== null &&
          l.payeeApproved &&
          l.position.uncoveredCents > 0 &&
          releaseRun(l.endsAt, l.timezone, now).getTime() <= next
      )
      .map((l) => l.position.uncoveredCents)
  );
}

/**
 * The Stripe-balance-short problem (PORTALS 9.9, 10.1 row 33): the next
 * run's top-ups are more than KOS's available balance. Null when it's
 * enough, or when the balance couldn't be read.
 */
export function stripeShortRow(
  dueCents: number,
  availableCents: number | null,
  now: Date,
  teamTimezone: string
): StripeShortRow | null {
  if (availableCents === null || dueCents <= 0 || dueCents <= availableCents) return null;
  return {
    key: "stripe-short",
    kind: "STRIPE_SHORT",
    dueCents,
    availableCents,
    shortCents: dueCents - availableCents,
    runOn: localDate(nextPayoutRun(now), teamTimezone),
  };
}

/**
 * Owner pay in five groups, each only with rows:
 * 1. Send by Zelle: trips over, nothing holding them, that the daily run
 *    doesn't pay (Zelle, or no direct deposit yet), with money left to send.
 *    Soonest due first. Guests' refunds paid back by hand join it, longest
 *    waiting first, after the owners who are late.
 * 2. To release: direct deposit for trips that are over, and what's held
 *    in a Zelle owner's Stripe balance, waiting for a super admin's Release
 *    (toReleaseCents, B37). Longest waiting first.
 * 3. Released: what a super admin released, still to reach the owner's
 *    bank. Soonest release first.
 * 4. Waiting on a decision: owner pay held after a cancellation, a dropped
 *    boat or a refund before the trip. Soonest trip first.
 * 5. Problems: KOS's Stripe balance short for the next run first, then
 *    failed payouts, newest first. Their trip boats aren't also listed to
 *    release or released: the payout has to be looked at first.
 * KOS fleet is never paid out, so its lines are left out.
 */
export function groupToPay(input: {
  lines: readonly PayLineFact[];
  owners: ReadonlyMap<string, OwnerPayFact>;
  failed: readonly FailedPayoutFact[];
  refunds?: readonly PendingRefundFact[];
  /** The next run's balance problem (stripeShortRow), when there is one. */
  stripeShort?: StripeShortRow | null;
  now: Date;
}): ToPay {
  const { lines, owners, failed, now } = input;
  const owner = (id: string): OwnerPayFact =>
    owners.get(id) ?? { name: "Owner", zelleContact: null, bankLast4: null };
  const base = (l: PayLineFact) => ({
    ownerAccountId: l.ownerAccountId,
    ownerName: owner(l.ownerAccountId).name,
    tripId: l.tripId,
    tripRef: l.tripRef,
    boatName: l.boatName,
    tripOn: localDate(l.startsAt, l.timezone),
  });

  const failedTripBoats = new Set(failed.map((f) => f.tripBoatId));
  const zelle: ZelleRow[] = [];
  const toRelease: ReleaseRow[] = [];
  const auto: { row: AutoRow; releasesAt: number }[] = [];
  const decisions: { row: DecisionRow; startsAt: number }[] = [];

  for (const l of lines) {
    if (l.isHouse) continue;
    const why = l.hold ? DECISION_WHY[l.hold] : undefined;
    if (why) {
      decisions.push({
        row: {
          ...base(l),
          key: `decision-${l.tripBoatId}`,
          kind: "DECISION",
          tripBoatId: l.tripBoatId,
          why,
          suggestedCents: l.suggestedAfterCancelCents,
        },
        startsAt: l.startsAt.getTime(),
      });
      continue;
    }
    if (l.hold !== null) continue;

    // Zelle, then what's held in their Stripe balance (bankPartCents) goes to their bank.
    const left = zelleToSendCents(l);
    if (left > 0) {
      const dueOn = payoutDay(l.endsAt, l.timezone);
      zelle.push({
        ...base(l),
        key: `zelle-${l.tripBoatId}`,
        kind: "ZELLE",
        tripBoatId: l.tripBoatId,
        endedOn: lastLocalDay(l.endsAt, l.timezone),
        dueOn,
        daysLate: diffDays(localDate(now, l.timezone), dueOn),
        zelleContact: owner(l.ownerAccountId).zelleContact,
        approved: l.payeeApproved,
        amountCents: left,
      });
    }

    if (failedTripBoats.has(l.tripBoatId)) continue;
    const release = toReleaseCents(l);
    if (release > 0) {
      toRelease.push({
        ...base(l),
        key: `release-${l.tripBoatId}`,
        kind: "RELEASE",
        tripBoatId: l.tripBoatId,
        endedOn: lastLocalDay(l.endsAt, l.timezone),
        amountCents: release,
        bankLast4: owner(l.ownerAccountId).bankLast4,
        approved: l.bankApproved,
      });
      continue;
    }
    const deposit = bankPartCents(l);
    if (deposit <= 0 || l.releasedAt === null) continue;
    const releasesAt = releaseRun(l.endsAt, l.timezone, now);
    auto.push({
      row: {
        ...base(l),
        key: `auto-${l.tripBoatId}`,
        kind: "AUTO",
        amountCents: deposit,
        releasesOn: localDate(releasesAt, l.timezone),
        bankLast4: owner(l.ownerAccountId).bankLast4,
        sending: l.position.pendingCents > 0,
      },
      releasesAt: releasesAt.getTime(),
    });
  }

  // Soonest due first: the most days late.
  zelle.sort(
    (a, b) =>
      b.daysLate - a.daysLate || b.amountCents - a.amountCents || a.tripRef.localeCompare(b.tripRef)
  );
  const refundRows: RefundRow[] = (input.refunds ?? [])
    .map((r) => {
      const sinceOn = localDate(r.createdAt, TEAM_TIMEZONE);
      return {
        key: `refund-${r.refundId}`,
        kind: "REFUND" as const,
        refundId: r.refundId,
        tripId: r.tripId,
        tripRef: r.tripRef,
        guestName: r.guestName,
        method: r.method,
        amountCents: r.amountCents,
        sinceOn,
        daysWaiting: Math.max(0, diffDays(teamToday(now), sinceOn)),
      };
    })
    .sort((a, b) => b.daysWaiting - a.daysWaiting || a.tripRef.localeCompare(b.tripRef));
  // Owners already late first, then guests' refunds, then owners not late yet.
  const send: (ZelleRow | RefundRow)[] = [
    ...zelle.filter((z) => z.daysLate > 0),
    ...refundRows,
    ...zelle.filter((z) => z.daysLate <= 0),
  ];
  // Longest waiting first: the trip that ended first.
  toRelease.sort(
    (a, b) =>
      (a.endedOn < b.endedOn ? -1 : a.endedOn > b.endedOn ? 1 : 0) ||
      a.tripRef.localeCompare(b.tripRef)
  );
  const autoRows = auto
    .sort((a, b) => a.releasesAt - b.releasesAt || a.row.ownerName.localeCompare(b.row.ownerName))
    .map((a) => a.row);
  const decisionRows = decisions
    .sort((a, b) => a.startsAt - b.startsAt || a.row.tripRef.localeCompare(b.row.tripRef))
    .map((d) => d.row);

  const problems: ProblemRow[] = [...failed]
    .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
    .map((f) => ({
      key: `failed-${f.payoutId}`,
      kind: "FAILED",
      payoutId: f.payoutId,
      ownerAccountId: f.ownerAccountId,
      ownerName: owner(f.ownerAccountId).name,
      tripId: f.tripId,
      tripRef: f.tripRef,
      boatName: f.boatName,
      tripOn: localDate(f.startsAt, f.timezone),
      method: f.method,
      amountCents: f.amountCents,
      bankLast4: owner(f.ownerAccountId).bankLast4,
      failureReason: f.failureReason,
      sentOn: localDate(f.sentAt, f.timezone),
    }));

  const problemRows: PayRow[] = [...(input.stripeShort ? [input.stripeShort] : []), ...problems];
  const sendCents = sum(send.map((r) => r.amountCents));
  const all: PayGroup[] = [
    { key: "ZELLE", rows: send, totalCents: sendCents },
    { key: "RELEASE", rows: toRelease, totalCents: sum(toRelease.map((r) => r.amountCents)) },
    { key: "AUTO", rows: autoRows, totalCents: sum(autoRows.map((r) => r.amountCents)) },
    {
      key: "DECISION",
      rows: decisionRows,
      totalCents: sum(decisionRows.map((r) => r.suggestedCents ?? 0)),
    },
    { key: "PROBLEMS", rows: problemRows, totalCents: sum(problems.map((r) => r.amountCents)) },
  ];
  const groups = all.filter((g) => g.rows.length > 0);

  return {
    groups,
    zelleCents: sendCents,
    zelleCount: send.length,
    releaseCents: sum(toRelease.map((r) => r.amountCents)),
  };
}
