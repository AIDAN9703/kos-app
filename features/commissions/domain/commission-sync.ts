import { payoutDay } from "@/features/owner-payouts/domain/payout-date";
import type { LocalDate } from "@/shared/domain/local-time";
import type { CommissionStatus, TripStage } from "@/shared/domain/values";
import { commissionAmountCents, type Bps, type Cents } from "@/shared/money";
import { commissionPayableOn } from "./brought";

/**
 * Keeping a trip's BROUGHT commission in step with the trip (PORTALS 10.1
 * rows 34–35, open question 4, rule 2.6). Pure: syncTripCommission reads the
 * facts, asks for the steps and writes them.
 *
 * - Booked (Reserved or Confirmed): the row exists, with the broker's rate
 *   frozen on it the first time. Its amount is an estimate, kept up to date.
 * - Completed: locked at the trip's KOS keeps then, payable the day after the
 *   trip (the owner's payout day, payout-date.ts).
 * - Cancelled: locked when cancelled, payable the day after the cancel. It's
 *   the frozen rate of what KOS kept after the refunds, worked out again until
 *   it's paid (commissionDue).
 * - Lost, or back before booking: an unpaid row is cancelled. A Lost trip pays none.
 * - Brought by changes: the old broker's unpaid row is cancelled; the new one
 *   is written at their own rate.
 * - A paid row is never touched. If another broker was already paid for
 *   bringing it, nothing new is written: staff settle that by hand.
 * - A broker with no rate gets no row: the card reads "No rate set" until one
 *   is set, and the next sync freezes it.
 */

export interface SyncRow {
  id: string;
  brokerId: string;
  status: CommissionStatus;
  rateBps: Bps | null;
  amountCents: Cents;
  lockedAt: Date | null;
  payableOn: LocalDate | null;
}

export interface SyncFacts {
  stage: TripStage;
  /** trip.brought_by_broker_id and that broker's own rate; null is KOS itself. */
  broughtBy: { brokerId: string; rateBps: Bps | null } | null;
  /** The trip's BROUGHT rows, any status. */
  rows: readonly SyncRow[];
  /** KOS keeps on the trip now, before commission (tripEconomics). */
  kosKeepsCents: Cents;
  boats: readonly { endsAt: Date; removedAt: Date | null }[];
  timezone: string;
  now: Date;
}

export type CancelWhy = "BROKER_CHANGED" | "LOST" | "NOT_BOOKED";

export interface CommissionWrite {
  rateBps: Bps | null;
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
  const target = f.broughtBy?.brokerId ?? null;
  const steps: SyncStep[] = f.rows
    .filter((r) => r.brokerId !== target && r.status === "OWED")
    .map((r) => ({ kind: "CANCEL", id: r.id, brokerId: r.brokerId, why: "BROKER_CHANGED" }));
  if (!f.broughtBy) return steps;

  const mine = f.rows.find((r) => r.brokerId === f.broughtBy?.brokerId) ?? null;
  if (mine?.status === "PAID") return steps;
  if (!EARNING_STAGES.includes(f.stage)) {
    if (mine?.status === "OWED") {
      steps.push({ kind: "CANCEL", id: mine.id, brokerId: mine.brokerId, why: f.stage === "LOST" ? "LOST" : "NOT_BOOKED" });
    }
    return steps;
  }
  if (f.rows.some((r) => r.brokerId !== f.broughtBy?.brokerId && r.status === "PAID")) return steps;

  const live = mine?.status === "OWED" ? mine : null;
  const rateBps = live ? live.rateBps : f.broughtBy.rateBps;
  if (!live && rateBps === null) return steps;

  const closed = f.stage === "COMPLETED" || f.stage === "CANCELLED";
  const lock = !closed
    ? { lockedAt: null, payableOn: null }
    : live?.lockedAt
      ? { lockedAt: live.lockedAt, payableOn: live.payableOn }
      : {
          lockedAt: f.now,
          payableOn:
            f.stage === "COMPLETED"
              ? (commissionPayableOn(f.boats, f.timezone) ?? payoutDay(f.now, f.timezone))
              : payoutDay(f.now, f.timezone),
        };
  // A fixed amount stays as it is, and so does one locked on a Completed trip: it's final.
  const final = live !== null && (rateBps === null || (f.stage === "COMPLETED" && live.lockedAt !== null));
  const amountCents = final ? live.amountCents : commissionAmountCents(f.kosKeepsCents, rateBps ?? 0);
  const write: CommissionWrite = { rateBps, amountCents, ...lock };

  if (!mine) {
    steps.push({ kind: "CREATE", brokerId: f.broughtBy.brokerId, write });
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
