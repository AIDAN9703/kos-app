import { payoutDay } from "@/features/owner-payouts/domain/payout-date";
import type { LocalDate } from "@/shared/domain/local-time";
import type { CommissionStatus, TripStage } from "@/shared/domain/values";
import type { CommissionBasis } from "@/shared/domain/values";
import {
  commissionAmountCents,
  commissionBaseCents,
  type Bps,
  type Cents,
  type CommissionBases,
} from "@/shared/money";
import { commissionPayableOn } from "./brought";

/**
 * Keeping a trip's BROUGHT commission in step with the trip (PORTALS 10.1
 * rows 34–35, open question 4, rule 2.6). Pure: syncTripCommission reads the
 * facts, asks for the steps and writes them.
 *
 * - Booked (Reserved or Confirmed): the row exists, with the broker's rate
 *   frozen on it the first time, a share of the trip price (B42). Its amount
 *   is an estimate, kept up to date. A row keeps the basis it was written
 *   with: one from before 0099 stays a share of KOS keeps.
 * - Completed: locked at its basis then, payable the day after the trip (the
 *   owner's payout day, payout-date.ts).
 * - Cancelled: locked when cancelled, payable the day after the cancel. It's
 *   the frozen rate of what was kept after the refunds, worked out again
 *   until it's paid (commissionDue).
 * - Lost, or back before booking: an unpaid row is cancelled. A Lost trip pays none.
 * - Reassigned: the old broker's unpaid row is cancelled; the new one is
 *   written at their own rate. A row that comes back keeps the rate frozen
 *   on it.
 * - A paid row is never touched. If another broker was already paid for
 *   the trip, nothing new is written: staff settle that by hand.
 * - A fixed amount (no rate) is the old spreadsheet's. It's settled with
 *   the trip whoever the trip is assigned to: locked when the trip is
 *   Completed or Cancelled, cancelled when it's Lost, never by a reassign.
 *   While another broker's is owed on the trip nothing new is written, as
 *   with a paid one.
 * - A broker with no rate gets no row: the card reads "No rate set" until one
 *   is set, and the next sync freezes it.
 */

export interface SyncRow {
  id: string;
  brokerId: string;
  status: CommissionStatus;
  rateBps: Bps | null;
  basis: CommissionBasis;
  amountCents: Cents;
  lockedAt: Date | null;
  payableOn: LocalDate | null;
}

export interface SyncFacts {
  stage: TripStage;
  /** The outside broker the trip is assigned to, and their own rate; null when it's KOS's. */
  broker: { brokerId: string; rateBps: Bps | null } | null;
  /** The trip's BROUGHT rows, any status. */
  rows: readonly SyncRow[];
  /** The trip's bases now, before commission (commissionBases of tripEconomics). */
  bases: CommissionBases;
  boats: readonly { endsAt: Date; removedAt: Date | null }[];
  timezone: string;
  now: Date;
}

export type CancelWhy = "BROKER_CHANGED" | "LOST" | "NOT_BOOKED";

export interface CommissionWrite {
  rateBps: Bps | null;
  basis: CommissionBasis;
  amountCents: Cents;
  lockedAt: Date | null;
  payableOn: LocalDate | null;
}

export type SyncStep =
  | { kind: "CANCEL"; id: string; brokerId: string; why: CancelWhy }
  | { kind: "CREATE"; brokerId: string; write: CommissionWrite }
  | {
      kind: "UPDATE";
      id: string;
      brokerId: string;
      write: CommissionWrite;
      /** What staff see in the history; null when only the estimate moved. */
      change: "REVIVED" | "LOCKED" | "UNLOCKED" | null;
    };

const EARNING_STAGES: readonly TripStage[] = ["RESERVED", "CONFIRMED", "COMPLETED", "CANCELLED"];

export function commissionSteps(f: SyncFacts): SyncStep[] {
  const target = f.broker?.brokerId ?? null;
  // Another broker's unpaid row goes with the reassign; a fixed amount stays with the trip.
  const steps: SyncStep[] = f.rows
    .filter((r) => r.brokerId !== target && r.status === "OWED")
    .flatMap((r): SyncStep[] =>
      r.rateBps === null
        ? fixedSteps(f, r)
        : [{ kind: "CANCEL", id: r.id, brokerId: r.brokerId, why: "BROKER_CHANGED" }]
    );
  if (!f.broker) return steps;

  const mine = f.rows.find((r) => r.brokerId === f.broker?.brokerId) ?? null;
  if (mine?.status === "PAID") return steps;
  if (!EARNING_STAGES.includes(f.stage)) {
    if (mine?.status === "OWED") {
      steps.push({ kind: "CANCEL", id: mine.id, brokerId: mine.brokerId, why: f.stage === "LOST" ? "LOST" : "NOT_BOOKED" });
    }
    return steps;
  }
  // Another broker's paid row, or their fixed amount still owed: staff settle the trip by hand.
  const byHand = f.rows.some(
    (r) => r.brokerId !== f.broker?.brokerId && (r.status === "PAID" || (r.status === "OWED" && r.rateBps === null))
  );
  if (byHand) return steps;

  const live = mine?.status === "OWED" ? mine : null;
  const rateBps = live ? live.rateBps : (mine?.rateBps ?? f.broker.rateBps);
  if (!live && rateBps === null) return steps;
  // A row that comes back keeps what it was frozen with; a new one is a share of the trip price.
  const basis: CommissionBasis = mine?.basis ?? "TRIP_PRICE";

  const closed = f.stage === "COMPLETED" || f.stage === "CANCELLED";
  const lock = !closed
    ? { lockedAt: null, payableOn: null }
    : live?.lockedAt
      ? { lockedAt: live.lockedAt, payableOn: live.payableOn }
      : closeLock(f);
  // A fixed amount stays as it is, and so does one locked on a Completed trip: it's final.
  const final = live !== null && (rateBps === null || (f.stage === "COMPLETED" && live.lockedAt !== null));
  const amountCents = final
    ? live.amountCents
    : commissionAmountCents(commissionBaseCents(basis, f.bases), rateBps ?? 0);
  const write: CommissionWrite = { rateBps, basis, amountCents, ...lock };

  if (!mine) {
    steps.push({ kind: "CREATE", brokerId: f.broker.brokerId, write });
  } else if (!live) {
    steps.push({ kind: "UPDATE", id: mine.id, brokerId: mine.brokerId, write, change: "REVIVED" });
  } else if (
    live.amountCents !== write.amountCents ||
    (live.lockedAt?.getTime() ?? null) !== (write.lockedAt?.getTime() ?? null) ||
    live.payableOn !== write.payableOn
  ) {
    const change = !live.lockedAt && write.lockedAt ? "LOCKED" : live.lockedAt && !write.lockedAt ? "UNLOCKED" : null;
    steps.push({ kind: "UPDATE", id: live.id, brokerId: live.brokerId, write, change });
  }
  return steps;
}

/** Locking at the close: payable the day after the trip when it's Completed, else the day after now. */
function closeLock(f: SyncFacts): { lockedAt: Date; payableOn: LocalDate } {
  return {
    lockedAt: f.now,
    payableOn:
      f.stage === "COMPLETED"
        ? (commissionPayableOn(f.boats, f.timezone) ?? payoutDay(f.now, f.timezone))
        : payoutDay(f.now, f.timezone),
  };
}

/** Another broker's fixed amount, owed: locked as it is when the trip closes, cancelled when it's Lost. */
function fixedSteps(f: SyncFacts, row: SyncRow): SyncStep[] {
  if (f.stage === "LOST") return [{ kind: "CANCEL", id: row.id, brokerId: row.brokerId, why: "LOST" }];
  if (row.lockedAt || (f.stage !== "COMPLETED" && f.stage !== "CANCELLED")) return [];
  const write: CommissionWrite = {
    rateBps: null,
    basis: row.basis,
    amountCents: row.amountCents,
    ...closeLock(f),
  };
  return [{ kind: "UPDATE", id: row.id, brokerId: row.brokerId, write, change: "LOCKED" }];
}
